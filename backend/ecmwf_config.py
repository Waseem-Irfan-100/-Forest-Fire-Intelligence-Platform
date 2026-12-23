"""
Shared ECMWF pipeline configuration and helpers.
"""
from __future__ import annotations
import os

import json
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import psycopg2

DB_CONFIG = {
    "dbname": "forestfiredb",
    "user": os.getenv("DB_USER", "postgres"),
    "password": os.getenv("DB_PASSWORD", ""),
    "host": os.getenv("DB_HOST", "localhost"),
    "port": os.getenv("DB_PORT", "5433"),
}

FORECAST_HOURS = [0, 6 , 12 , 18 , 24, 48, 72]
IST = ZoneInfo("Asia/Kolkata")
# ECMWF 00Z open data is typically on the web after ~13:30 IST.
PUBLICATION_CUTOFF = time(13, 40)

DATA_DIR = Path("data/ecmwf")
MANIFEST_PATH = DATA_DIR / "cycle_manifest.json"

ECMWF_BASE = "https://data.ecmwf.int/forecasts/{cycle_date}/00z/ifs/0p25/oper"
MIN_GRIB_MB = 50
MIN_ROWS_PER_HOUR = 500


def cycle_midnight_utc(cycle_date: date) -> datetime:
    return datetime(
        cycle_date.year,
        cycle_date.month,
        cycle_date.day,
        tzinfo=timezone.utc,
    )


def resolve_cycle_date(now: datetime | None = None) -> date:
    """
    Pick today's 00Z cycle after publication cutoff (IST), else yesterday.
    """
    if now is None:
        now = datetime.now(IST)
    elif now.tzinfo is None:
        now = now.replace(tzinfo=IST)
    else:
        now = now.astimezone(IST)

    today = now.date()
    if now.time() < PUBLICATION_CUTOFF:
        return today - timedelta(days=1)
    return today


def grib_filename(cycle_date: date, hour: int) -> str:
    return f"{cycle_date.strftime('%Y%m%d')}000000-{hour}h-oper-fc.grib2"


def grib_url(cycle_date: date, hour: int) -> str:
    base = ECMWF_BASE.format(cycle_date=cycle_date.strftime("%Y%m%d"))
    return f"{base}/{grib_filename(cycle_date, hour)}"


def write_manifest(payload: dict) -> Path:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    MANIFEST_PATH.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    return MANIFEST_PATH


def read_manifest() -> dict | None:
    if not MANIFEST_PATH.is_file():
        return None
    try:
        return json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    except json.JSONDecodeError:
        return None


def db_connect():
    return psycopg2.connect(**DB_CONFIG)


def _hours_present(conn, table: str, cycle_ts: datetime, hours: list[int]) -> set[int]:
    cur = conn.cursor()
    cur.execute(
        f"""
        SELECT forecast_hour, COUNT(*)::int
        FROM wildfire.{table}
        WHERE timestamp = %s
          AND forecast_hour = ANY(%s)
        GROUP BY forecast_hour
        """,
        (cycle_ts, hours),
    )
    rows = cur.fetchall()
    cur.close()
    return {int(h) for h, count in rows if count >= MIN_ROWS_PER_HOUR}


def weather_cycle_complete(conn, cycle_date: date) -> bool:
    cycle_ts = cycle_midnight_utc(cycle_date)
    present = _hours_present(conn, "weather_grid", cycle_ts, FORECAST_HOURS)
    if present == set(FORECAST_HOURS):
        return True
    present_arch = _hours_present(conn, "weather_archive", cycle_ts, [0])
    # Archive only stores 0h; full set must be in weather_grid for skip.
    return present == set(FORECAST_HOURS)


def fwi_cycle_complete(conn, cycle_date: date) -> bool:
    cycle_ts = cycle_midnight_utc(cycle_date)
    present = _hours_present(conn, "fwi_grid", cycle_ts, FORECAST_HOURS)
    return present == set(FORECAST_HOURS)


def local_grib_complete(cycle_date: date) -> bool:
    for hour in FORECAST_HOURS:
        path = DATA_DIR / grib_filename(cycle_date, hour)
        if not path.is_file():
            return False
        if path.stat().st_size < MIN_GRIB_MB * 1024 * 1024:
            return False
    return True


def build_pipeline_manifest(cycle_date: date, conn) -> dict:
    weather_ok = weather_cycle_complete(conn, cycle_date)
    fwi_ok = fwi_cycle_complete(conn, cycle_date)
    grib_ok = local_grib_complete(cycle_date)

    return {
        "cycle_date": cycle_date.isoformat(),
        "forecast_hours": FORECAST_HOURS,
        "skip_download": weather_ok or grib_ok,
        "skip_archive": weather_ok,
        "skip_load": weather_ok,
        "skip_fwi": fwi_ok and weather_ok,
        "weather_in_db": weather_ok,
        "fwi_in_db": fwi_ok,
        "grib_on_disk": grib_ok,
        "resolved_at": datetime.now(timezone.utc).isoformat(),
    }
