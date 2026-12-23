"""
Forest Fire FWI calculator — ECMWF forecast pipeline (NG_FWI adapter).
=======================================================================

Forecast hours in weather_grid : 0h, 6h, 12h, 18h, 24h, 48h, 72h

Time-increment rules (matches physical spacing between ECMWF valid times):
  0h  → 6h   : dt = 6 h
  6h  → 12h  : dt = 6 h
  12h → 18h  : dt = 6 h
  18h → 24h  : dt = 6 h
  24h → 48h  : dt = 24 h
  48h → 72h  : dt = 24 h

Accumulated-precipitation handling
-----------------------------------
ECMWF `tp` is accumulated from T+0 of the analysis cycle.
Per-step rain = tp[fh] - tp[fh_prev]  (clamped >= 0).
At fh=0 the value is used directly (no previous step).

Initialisation strategy  (NO 21h anchor — removed)
----------------------------------------------------
The previous ECMWF cycle produces fwi_archive rows for
fh = 0, 6, 12, 18, 24.  We use the **latest available** of those
archived snapshots as the starting state for the new cycle.

Priority order:
  1. fwi_archive at fh=24 of the previous cycle  (best — most recent state)
  2. fwi_archive at fh=18 of the previous cycle
  3. fwi_archive at fh=12 of the previous cycle
  4. fwi_archive at fh=6  of the previous cycle
  5. fwi_archive at fh=0  of the previous cycle
  6. NG_FWI cold-start defaults (FFMC=85, DMC=6, DC=15)

This mirrors exactly how NG_FWI.py chains state: the output state
of the last timestep in one run becomes ffmc_old / dmc_old / dc_old
for the next run.

Archiving
---------
After each cycle, fh = 0, 6, 12, 18, 24 rows are archived to
fwi_archive so the next cycle can use them for initialisation.
"""
from __future__ import annotations
import os

import math
import sys
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Optional

import psycopg2
from psycopg2.extras import execute_batch

import NG_FWI as ng
from util import local_hour, sunrise_sunset_hours

# ─────────────────────────────────────────────────────────────────
# CONFIG  (mirrors ecmwf_config.py)
# ─────────────────────────────────────────────────────────────────
DB_CONFIG = {
    "dbname":   "forestfiredb",
    "user":     os.getenv("DB_USER", "postgres"),
    "password": os.getenv("DB_PASSWORD", ""),
    "host":     os.getenv("DB_HOST", "localhost"),
    "port":     os.getenv("DB_PORT", "5433"),
}

# All forecast hours stored in weather_grid
FORECAST_HOURS: list[int] = [0, 6, 12, 18, 24, 48, 72]

# Hours whose FWI results are archived for next-cycle initialisation
ARCHIVE_HOURS: list[int] = [0, 6, 12, 18, 24]

# Explicit time-increment (hours) between consecutive forecast steps
# Key = current forecast_hour, Value = dt from previous step
STEP_DT: dict[int, float] = {
    0:  6.0,   # fh=0 is the first step; dt = 6 h (analysis → +6h)
    6:  6.0,
    12: 6.0,
    18: 6.0,
    24: 6.0,   # +18h → +24h
    48: 24.0,  # +24h → +48h
    72: 24.0,  # +48h → +72h
}

# UTC offset for India (IST = UTC+5:30)
TZ_OFFSET: float = 5.5

# Candidate init forecast_hours from previous cycle, in preference order
INIT_FH_CANDIDATES: list[int] = [24, 18, 12, 6, 0]

# Batch sizes for DB inserts
BATCH_SIZE:   int = 500
INSERT_BATCH: int = 5000


# ─────────────────────────────────────────────────────────────────
# UNIT-CONVERSION HELPERS
# ─────────────────────────────────────────────────────────────────

def pg_num(value) -> float:
    """Finite float safe for PostgreSQL — maps NaN / Inf → 0."""
    try:
        x = float(value)
    except (TypeError, ValueError):
        return 0.0
    return x if math.isfinite(x) else 0.0


def rh_from_t2m_d2m(t2m_k: float, d2m_k: float) -> float:
    """RH (%) from 2-m temperature and dewpoint, both in Kelvin."""
    t  = t2m_k - 273.15
    td = d2m_k - 273.15
    es = 6.112 * math.exp(17.67 * t  / (t  + 243.5))
    e  = 6.112 * math.exp(17.67 * td / (td + 243.5))
    if es <= 0:
        return 0.0
    return min(100.0, max(0.0, 100.0 * e / es))


def ws_kmh(u10: float, v10: float) -> float:
    """Wind speed in km/h from 10-m u/v components (m/s)."""
    return math.sqrt(u10 * u10 + v10 * v10) * 3.6


def prec_mm(tp_m: float) -> float:
    """ECMWF total precipitation (metres) → mm, clamped >= 0."""
    return max(0.0, tp_m * 1000.0)


def temp_c(t2m_k: float) -> float:
    return t2m_k - 273.15


def wx_from_db_row(row: tuple) -> dict:
    """
    Build a weather dict from a weather_grid DB row tuple
    (t2m, d2m, u10, v10, tp).
    prec_accum is the raw ECMWF accumulated tp (mm); differencing is
    done in process_cell() to derive per-step rain.
    """
    t2m, d2m, u10, v10, tp = row
    return {
        "temp":       temp_c(t2m),
        "rh":         rh_from_t2m_d2m(t2m, d2m),
        "ws":         ws_kmh(u10, v10),
        "prec_accum": prec_mm(tp),
    }


def parse_ts(value) -> datetime:
    """Parse any timestamp representation to a UTC-aware datetime."""
    if isinstance(value, datetime):
        dt = value
    else:
        text = str(value).replace("Z", "+00:00")
        if "T" not in text and " " in text:
            text = text.replace(" ", "T", 1)
        dt = datetime.fromisoformat(text)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


# ─────────────────────────────────────────────────────────────────
# SAFE WRAPPERS FOR NG_FWI MOISTURE → CODE CONVERSIONS
# ─────────────────────────────────────────────────────────────────

def safe_mcdmc_to_dmc(mcdmc: float) -> float:
    """Convert duff moisture content → DMC code, guarding domain errors."""
    if mcdmc <= 20.0:
        return 0.0
    try:
        return ng.mcdmc_to_dmc(mcdmc)
    except (ValueError, ZeroDivisionError):
        return 0.0


def safe_mcdc_to_dc(mcdc: float) -> float:
    """Convert DC moisture content → DC code, guarding domain errors."""
    if mcdc <= 0.0:
        return 0.0
    try:
        return ng.mcdc_to_dc(mcdc)
    except (ValueError, ZeroDivisionError):
        return 0.0


# ─────────────────────────────────────────────────────────────────
# FWI STATE  (mirrors the per-station state in NG_FWI._stnHFWI)
# ─────────────────────────────────────────────────────────────────

@dataclass
class FwiState:
    """
    Continuous fuel-moisture state carried between timesteps.
    Mirrors the variables maintained in NG_FWI._stnHFWI:
      mcffmc  — fine fuel moisture content (%)
      mcdmc   — duff moisture content (%)
      mcdc    — drought code moisture content (%)
      prec_cumulative — canopy rain accumulator for FFMC intercept (mm)
      canopy_drying   — consecutive dry-unit counter for canopy reset
    """
    mcffmc:          float
    mcdmc:           float
    mcdc:            float
    prec_cumulative: float = 0.0
    canopy_drying:   float = 0.0

    @classmethod
    def defaults(cls) -> "FwiState":
        """NG_FWI cold-start defaults: FFMC=85, DMC=6, DC=15."""
        return cls.from_codes(ng.FFMC_DEFAULT, ng.DMC_DEFAULT, ng.DC_DEFAULT)

    @classmethod
    def from_codes(
        cls,
        ffmc: float,
        dmc:  float,
        dc:   float,
        prec_cumulative: float = 0.0,
        canopy_drying:   float = 0.0,
    ) -> "FwiState":
        """Construct from the published code values (FFMC, DMC, DC)."""
        return cls(
            mcffmc=ng.ffmc_to_mcffmc(pg_num(ffmc)),
            mcdmc =ng.dmc_to_mcdmc( pg_num(dmc)),
            mcdc  =ng.dc_to_mcdc(   pg_num(dc)),
            prec_cumulative=pg_num(prec_cumulative),
            canopy_drying  =pg_num(canopy_drying),
        )

    @classmethod
    def from_row(cls, row: tuple) -> "FwiState":
        """Construct from a fwi_archive DB row (ffmc, dmc, dc, prec_cum, canopy)."""
        ffmc, dmc, dc, prec_cum, canopy = row
        return cls.from_codes(ffmc, dmc, dc, prec_cum, canopy)


# ─────────────────────────────────────────────────────────────────
# CANOPY INTERCEPTION  (exact copy of NG_FWI.rain_since_intercept_reset)
# ─────────────────────────────────────────────────────────────────

def update_canopy(rain_mm: float, canopy: dict, dry_units: float = 1.0) -> dict:
    """
    Update the canopy rain accumulator.

    Mirrors NG_FWI.rain_since_intercept_reset():
      • if raining (or no prior rain), reset drying counter
      • if dry, increment drying counter; reset accumulator after 5 units
    dry_units should equal time_increment so multi-hour steps age correctly.
    """
    TARGET = 5.0
    if rain_mm > 0 or canopy["rain_total_prev"] == 0:
        canopy["drying_since_intercept"] = 0.0
    else:
        canopy["drying_since_intercept"] += dry_units
        if canopy["drying_since_intercept"] >= TARGET:
            canopy["rain_total_prev"] = 0.0
            canopy["drying_since_intercept"] = 0.0
    return canopy


# ─────────────────────────────────────────────────────────────────
# CORE SINGLE-STEP FWI  (mirrors NG_FWI._stnHFWI inner loop body)
# ─────────────────────────────────────────────────────────────────

def fwi_step(
    state:          FwiState,
    temp:           float,
    rh:             float,
    ws:             float,
    prec:           float,       # per-step precipitation (mm), NOT accumulated
    utc_dt:         datetime,
    lat:            float,
    lon:            float,
    time_increment: float = 6.0,
) -> tuple["FwiState", dict]:
    """
    Advance FWI moisture state by one timestep using official NG_FWI equations.

    Parameters
    ----------
    state          : current FwiState (mcffmc, mcdmc, mcdc, prec_cum, canopy_dry)
    temp           : air temperature (°C)
    rh             : relative humidity (%, 0–100)
    ws             : wind speed (km/h)
    prec           : per-step precipitation (mm) — already differenced from ECMWF accum
    utc_dt         : UTC valid time of this step
    lat / lon      : grid cell coordinates (degrees)
    time_increment : hours elapsed since previous state snapshot (6 or 24)

    Returns
    -------
    new_state : updated FwiState
    out       : dict — ffmc, dmc, dc, isi, bui, fwi, dsr,
                       prec_cumulative, canopy_drying
    """
    yr, mon, day = utc_dt.year, utc_dt.month, utc_dt.day

    # Actual local clock hour — governs DMC/DC day-night gating
    hr       = local_hour(utc_dt, TZ_OFFSET)
    sunrise, sunset, _ = sunrise_sunset_hours(lat, lon, yr, mon, day, TZ_OFFSET)

    # Clamp inputs to physically valid ranges
    temp           = pg_num(temp)
    rh             = min(100.0, max(0.0, pg_num(rh)))
    ws             = max(0.0,          pg_num(ws))
    prec           = max(0.0,          pg_num(prec))
    time_increment = max(0.1,          pg_num(time_increment))

    # ── Canopy interception (NG_FWI.rain_since_intercept_reset equivalent) ──
    canopy = {
        "rain_total_prev":      state.prec_cumulative,
        "drying_since_intercept": state.canopy_drying,
    }
    canopy = update_canopy(prec, canopy, dry_units=time_increment)

    total_rain = canopy["rain_total_prev"] + prec
    if total_rain <= ng.FFMC_INTERCEPT:
        rain_ffmc = 0.0
    elif canopy["rain_total_prev"] > ng.FFMC_INTERCEPT:
        rain_ffmc = prec
    else:
        rain_ffmc = total_rain - ng.FFMC_INTERCEPT

    # ── FFMC (hourly_fine_fuel_moisture with time_increment) ─────────────────
    mcffmc = ng.hourly_fine_fuel_moisture(
        state.mcffmc, temp, rh, ws, rain_ffmc, time_increment
    )
    ffmc = ng.mcffmc_to_ffmc(mcffmc)

    # ── DMC (duff_moisture_code with day/night solar gating) ─────────────────
    mcdmc = ng.duff_moisture_code(
        state.mcdmc,
        hr, temp, rh, prec,
        sunrise, sunset,
        canopy["rain_total_prev"],
        time_increment,
    )
    dmc = safe_mcdmc_to_dmc(mcdmc)

    # ── DC (drought_code with day/night solar gating) ─────────────────────────
    mcdc = ng.drought_code(
        state.mcdc,
        hr, temp, prec,
        sunrise, sunset,
        canopy["rain_total_prev"],
        time_increment,
    )
    dc = safe_mcdc_to_dc(mcdc)

    # ── Composite indices ─────────────────────────────────────────────────────
    isi = pg_num(ng.initial_spread_index(ws, ffmc))
    bui = pg_num(ng.buildup_index(dmc, dc))
    fwi = pg_num(ng.fire_weather_index(isi, bui))
    dsr = pg_num(ng.daily_severity_rating(fwi))

    # ── Update canopy accumulator (done AFTER computing indices, like NG_FWI) ─
    new_prec_cum = canopy["rain_total_prev"] + prec

    new_state = FwiState(
        mcffmc          = mcffmc,
        mcdmc           = mcdmc,
        mcdc            = mcdc,
        prec_cumulative = new_prec_cum,
        canopy_drying   = canopy["drying_since_intercept"],
    )
    out = {
        "ffmc": pg_num(ffmc),
        "dmc":  pg_num(dmc),
        "dc":   pg_num(dc),
        "isi":  isi,
        "bui":  bui,
        "fwi":  fwi,
        "dsr":  dsr,
        "prec_cumulative": pg_num(new_prec_cum),
        "canopy_drying":   pg_num(canopy["drying_since_intercept"]),
    }
    return new_state, out


# ─────────────────────────────────────────────────────────────────
# DATABASE — READ HELPERS
# ─────────────────────────────────────────────────────────────────

def get_cycle_time(conn) -> datetime:
    """Return the 00Z valid time from weather_grid (min timestamp at fh=0)."""
    cur = conn.cursor()
    cur.execute(
        """
        SELECT MIN(timestamp)
        FROM wildfire.weather_grid
        WHERE forecast_hour = 0
        """
    )
    row = cur.fetchone()
    cur.close()
    if not row or row[0] is None:
        raise RuntimeError(
            "weather_grid has no forecast_hour=0 rows — run load_ecmwf.py first"
        )
    return parse_ts(row[0]).replace(minute=0, second=0, microsecond=0)


def grid_points(conn) -> list[tuple[float, float]]:
    """All distinct (lat, lon) pairs from weather_grid, ordered."""
    cur = conn.cursor()
    cur.execute(
        "SELECT DISTINCT lat, lon FROM wildfire.weather_grid ORDER BY lat, lon"
    )
    pts = [(float(r[0]), float(r[1])) for r in cur.fetchall()]
    cur.close()
    return pts


def fetch_weather_forecast(
    conn, lat: float, lon: float, forecast_hour: int
) -> Optional[tuple[datetime, dict]]:
    """
    Return (valid_time, wx_dict) for a specific forecast_hour from weather_grid.
    Returns None if the row does not exist.
    """
    cur = conn.cursor()
    cur.execute(
        """
        SELECT timestamp, t2m, d2m, u10, v10, tp
        FROM wildfire.weather_grid
        WHERE lat = %s AND lon = %s AND forecast_hour = %s
        LIMIT 1
        """,
        (lat, lon, forecast_hour),
    )
    row = cur.fetchone()
    cur.close()
    if row is None:
        return None
    return parse_ts(row[0]), wx_from_db_row(row[1:])


def load_fwi_state_for_init(
    conn,
    lat:          float,
    lon:          float,
    cycle_time:   datetime,
) -> Optional[FwiState]:
    """
    Load the best available FWI state from the previous ECMWF cycle.

    Searches fwi_archive for the previous cycle timestamp and tries
    forecast_hours in descending order: 24 → 18 → 12 → 6 → 0.
    Returns the first match, or None if nothing is found.

    This directly mirrors how NG_FWI chains state: the final snapshot
    of one run (ffmc_old, dmc_old, dc_old, prec_cumulative, canopy_drying)
    becomes the starting point of the next.
    """
    # Previous cycle = midnight UTC of the day before the current cycle
    prev_cycle_ts = (cycle_time - timedelta(days=1)).replace(
        hour=0, minute=0, second=0, microsecond=0
    )

    cur = conn.cursor()
    for fh in INIT_FH_CANDIDATES:
        try:
            cur.execute(
                """
                SELECT ffmc, dmc, dc, prec_cumulative, canopy_drying
                FROM wildfire.fwi_archive
                WHERE lat = %s AND lon = %s
                  AND forecast_hour = %s
                  AND ABS(EXTRACT(EPOCH FROM (timestamp - %s))) < 3600
                ORDER BY ABS(EXTRACT(EPOCH FROM (timestamp - %s)))
                LIMIT 1
                """,
                (lat, lon, fh, prev_cycle_ts, prev_cycle_ts),
            )
            row = cur.fetchone()
            if row is not None:
                cur.close()
                return FwiState.from_row(row)
        except psycopg2.Error:
            conn.rollback()
            # Try without state columns (older schema)
            try:
                cur.execute(
                    """
                    SELECT ffmc, dmc, dc
                    FROM wildfire.fwi_archive
                    WHERE lat = %s AND lon = %s
                      AND forecast_hour = %s
                      AND ABS(EXTRACT(EPOCH FROM (timestamp - %s))) < 3600
                    ORDER BY ABS(EXTRACT(EPOCH FROM (timestamp - %s)))
                    LIMIT 1
                    """,
                    (lat, lon, fh, prev_cycle_ts, prev_cycle_ts),
                )
                row = cur.fetchone()
                if row is not None:
                    cur.close()
                    return FwiState.from_codes(row[0], row[1], row[2])
            except psycopg2.Error:
                conn.rollback()

    cur.close()
    return None


# ─────────────────────────────────────────────────────────────────
# PER-CELL FORECAST PROCESSING
# ─────────────────────────────────────────────────────────────────

def process_cell(
    conn,
    lat:        float,
    lon:        float,
    cycle_time: datetime,
    verbose:    bool = False,
) -> list[tuple]:
    """
    Compute FWI for all forecast hours at one grid cell.

    Initialisation
    ---------------
    Loads the best available FWI state from the previous cycle's fwi_archive
    (fh=24 preferred, then 18, 12, 6, 0).  If nothing is in the archive,
    falls back to NG_FWI cold-start defaults.

    This is the same approach as NG_FWI.hFWI() which takes ffmc_old / dmc_old /
    dc_old as the starting state and chains forward through every timestep.

    Precipitation
    -------------
    ECMWF tp is accumulated from T+0.  Per-step rain is differenced:
        prec_step[fh] = tp[fh] - tp[fh_prev]   (clamped >= 0)
    At fh=0 the accumulated value is used directly.

    Returns a list of DB-ready tuples, one per forecast_hour processed.
    """
    # ── Initialise state from previous cycle archive ──────────────────────────
    state = load_fwi_state_for_init(conn, lat, lon, cycle_time)
    if state is None:
        state = FwiState.defaults()
        if verbose:
            print(f"  [{lat:.2f},{lon:.2f}] cold-start (no archive found)")
    elif verbose:
        print(f"  [{lat:.2f},{lon:.2f}] init from fwi_archive (prev cycle)")

    # ── Prefetch all weather rows for this cell ───────────────────────────────
    wx_by_fh: dict[int, tuple[datetime, dict]] = {}
    for fh in FORECAST_HOURS:
        result = fetch_weather_forecast(conn, lat, lon, fh)
        if result is not None:
            wx_by_fh[fh] = result

    if not wx_by_fh:
        return []

    records:       list[tuple] = []
    prev_tp_accum: float = 0.0   # ECMWF accumulated tp at previous step (mm)

    # ── Chain through every forecast hour ────────────────────────────────────
    for fh in FORECAST_HOURS:
        if fh not in wx_by_fh:
            if verbose:
                print(f"  WARN [{lat:.2f},{lon:.2f}] fh={fh} missing, skipping")
            # Update tp accumulator even for missing steps so differencing
            # stays correct for subsequent steps
            continue

        valid_time, wx = wx_by_fh[fh]

        # Time increment from the explicit table
        dt = STEP_DT[fh]

        # Per-step precipitation from ECMWF accumulated tp
        cur_tp_accum = wx["prec_accum"]
        if fh == 0:
            prec_step = cur_tp_accum          # fh=0: use directly
        else:
            prec_step = max(0.0, cur_tp_accum - prev_tp_accum)

        # Advance FWI state one step
        state, out = fwi_step(
            state,
            wx["temp"],
            wx["rh"],
            wx["ws"],
            prec_step,
            valid_time,
            lat, lon,
            time_increment=dt,
        )

        records.append((
            valid_time, fh, lat, lon,
            out["ffmc"], out["dmc"],  out["dc"],
            out["isi"],  out["bui"],  out["fwi"], out["dsr"],
            out["prec_cumulative"], out["canopy_drying"],
        ))

        prev_tp_accum = cur_tp_accum

    return records


# ─────────────────────────────────────────────────────────────────
# DATABASE — SCHEMA
# ─────────────────────────────────────────────────────────────────

FWI_STATE_COLS = (
    ("prec_cumulative", "DOUBLE PRECISION DEFAULT 0"),
    ("canopy_drying",   "DOUBLE PRECISION DEFAULT 0"),
)

_CREATE_FWI_TABLE = """
    CREATE TABLE IF NOT EXISTS wildfire.{table} (
        timestamp       TIMESTAMPTZ      NOT NULL,
        forecast_hour   INTEGER          NOT NULL,
        lat             DOUBLE PRECISION NOT NULL,
        lon             DOUBLE PRECISION NOT NULL,
        ffmc            DOUBLE PRECISION,
        dmc             DOUBLE PRECISION,
        dc              DOUBLE PRECISION,
        isi             DOUBLE PRECISION,
        bui             DOUBLE PRECISION,
        fwi             DOUBLE PRECISION,
        dsr             DOUBLE PRECISION,
        prec_cumulative DOUBLE PRECISION DEFAULT 0,
        canopy_drying   DOUBLE PRECISION DEFAULT 0,
        PRIMARY KEY (timestamp, forecast_hour, lat, lon)
    )
"""


def ensure_schema(conn) -> None:
    """Create fwi_grid and fwi_archive tables; add any missing state columns."""
    cur = conn.cursor()
    for tbl in ("fwi_grid", "fwi_archive"):
        cur.execute(_CREATE_FWI_TABLE.format(table=tbl))
        for col, col_type in FWI_STATE_COLS:
            cur.execute(
                f"ALTER TABLE wildfire.{tbl} "
                f"ADD COLUMN IF NOT EXISTS {col} {col_type}"
            )
    conn.commit()
    cur.close()
    print("Schema OK: fwi_grid / fwi_archive")


# ─────────────────────────────────────────────────────────────────
# DATABASE — WRITE HELPERS
# ─────────────────────────────────────────────────────────────────

_INSERT_FWI = """
    INSERT INTO wildfire.fwi_grid
        (timestamp, forecast_hour, lat, lon,
         ffmc, dmc, dc, isi, bui, fwi, dsr,
         prec_cumulative, canopy_drying)
    VALUES (%s,%s,%s,%s, %s,%s,%s,%s,%s,%s,%s, %s,%s)
    ON CONFLICT (timestamp, forecast_hour, lat, lon) DO UPDATE SET
        ffmc            = EXCLUDED.ffmc,
        dmc             = EXCLUDED.dmc,
        dc              = EXCLUDED.dc,
        isi             = EXCLUDED.isi,
        bui             = EXCLUDED.bui,
        fwi             = EXCLUDED.fwi,
        dsr             = EXCLUDED.dsr,
        prec_cumulative = EXCLUDED.prec_cumulative,
        canopy_drying   = EXCLUDED.canopy_drying
"""

_INSERT_ARCHIVE = """
    INSERT INTO wildfire.fwi_archive
        (timestamp, forecast_hour, lat, lon,
         ffmc, dmc, dc, isi, bui, fwi, dsr,
         prec_cumulative, canopy_drying)
    SELECT
        timestamp, forecast_hour, lat, lon,
        ffmc, dmc, dc, isi, bui, fwi, dsr,
        prec_cumulative, canopy_drying
    FROM wildfire.fwi_grid
    WHERE forecast_hour = ANY(%s)
    ON CONFLICT (timestamp, forecast_hour, lat, lon) DO UPDATE SET
        ffmc            = EXCLUDED.ffmc,
        dmc             = EXCLUDED.dmc,
        dc              = EXCLUDED.dc,
        isi             = EXCLUDED.isi,
        bui             = EXCLUDED.bui,
        fwi             = EXCLUDED.fwi,
        dsr             = EXCLUDED.dsr,
        prec_cumulative = EXCLUDED.prec_cumulative,
        canopy_drying   = EXCLUDED.canopy_drying
"""


def truncate_fwi_grid(conn) -> None:
    cur = conn.cursor()
    cur.execute("TRUNCATE TABLE wildfire.fwi_grid")
    conn.commit()
    cur.close()


def insert_fwi_records(conn, records: list[tuple]) -> int:
    if not records:
        return 0
    cur = conn.cursor()
    try:
        execute_batch(cur, _INSERT_FWI, records, page_size=BATCH_SIZE)
        conn.commit()
        return len(records)
    except Exception:
        conn.rollback()
        raise
    finally:
        cur.close()


def archive_fwi_hours(conn) -> None:
    """
    Copy fh = 0, 6, 12, 18, 24 rows from fwi_grid → fwi_archive.
    These are the snapshots the NEXT cycle will use for initialisation,
    exactly mirroring how NG_FWI passes state between runs.
    """
    cur = conn.cursor()
    try:
        cur.execute(_INSERT_ARCHIVE, (ARCHIVE_HOURS,))
        conn.commit()
        print(f"Archived forecast_hours {ARCHIVE_HOURS} to fwi_archive")
    except Exception:
        conn.rollback()
        raise
    finally:
        cur.close()


# ─────────────────────────────────────────────────────────────────
# MAIN
# ─────────────────────────────────────────────────────────────────

def main() -> None:
    print("=" * 62)
    print("FWI CALCULATION  —  NG_FWI forecast adapter")
    print(f"  Forecast hours  : {FORECAST_HOURS}")
    print(f"  Step dt (h)     : {STEP_DT}")
    print(f"  Archive hours   : {ARCHIVE_HOURS}")
    print(f"  Init candidates : fh in {INIT_FH_CANDIDATES} (prev cycle archive)")
    print(f"  TZ offset       : UTC+{TZ_OFFSET} (IST)")
    print("=" * 62)

    read_conn  = psycopg2.connect(**DB_CONFIG)
    read_conn.autocommit = True
    write_conn = psycopg2.connect(**DB_CONFIG)

    try:
        ensure_schema(write_conn)

        cycle_time = get_cycle_time(read_conn)
        print(f"ECMWF cycle (fh=0 valid time): {cycle_time.isoformat()}")

        points = grid_points(read_conn)
        if not points:
            print("No grid points in weather_grid — run load_ecmwf.py first.")
            sys.exit(1)

        print(f"Grid cells to process: {len(points)}")
        truncate_fwi_grid(write_conn)

        all_records: list[tuple] = []
        inserted = 0
        skipped  = 0
        errors   = 0

        for i, (lat, lon) in enumerate(points, 1):
            if i % 500 == 0 or i == 1:
                print(f"  [{i}/{len(points)}] lat={lat:.2f} lon={lon:.2f}")

            try:
                recs = process_cell(
                    read_conn, lat, lon, cycle_time,
                    verbose=(i == 1),
                )
                if recs:
                    all_records.extend(recs)
                else:
                    skipped += 1
            except Exception as exc:
                errors += 1
                if errors <= 10:
                    print(f"  ERROR lat={lat} lon={lon}: {exc}")

            if len(all_records) >= INSERT_BATCH:
                try:
                    inserted += insert_fwi_records(write_conn, all_records)
                    all_records.clear()
                except Exception as exc:
                    print(f"  BATCH INSERT FAILED: {exc}")
                    all_records.clear()

        # Flush remaining
        if all_records:
            try:
                inserted += insert_fwi_records(write_conn, all_records)
            except Exception as exc:
                print(f"  FINAL INSERT FAILED: {exc}")

        # Archive fh = 0, 6, 12, 18, 24 for next-cycle initialisation
        try:
            archive_fwi_hours(write_conn)
        except Exception as exc:
            print(f"ARCHIVE FAILED: {exc}")

    finally:
        read_conn.close()
        write_conn.close()

    print("=" * 62)
    print(f"Done — inserted ~{inserted} rows | skipped {skipped} cells | errors {errors}")
    print("=" * 62)


if __name__ == "__main__":
    main()
