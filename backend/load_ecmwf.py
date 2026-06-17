import re
from datetime import date
from pathlib import Path

import cfgrib
import psycopg2

from ecmwf_config import (
    DATA_DIR,
    FORECAST_HOURS,
    db_connect,
    grib_filename,
    read_manifest,
    resolve_cycle_date,
)

# =====================================================
# PROCESS SINGLE GRIB FILE
# =====================================================
def process_file(grib_file, conn):
    print("\n" + "=" * 60)
    print("Processing:", grib_file.name)

    # ---------------------------------------------
    # Forecast hour from filename
    # ---------------------------------------------
    match = re.search(r"-(\d+)h-oper-fc\.grib2", grib_file.name)
    if not match:
        print(f"Skipping {grib_file.name} (could not parse forecast hour)")
        return
        
    forecast_hour = int(match.group(1))
    print("Forecast Hour:", forecast_hour)

    # ---------------------------------------------
    # Load ECMWF datasets
    # ---------------------------------------------
    datasets = cfgrib.open_datasets(str(grib_file))

    wind_ds = None
    temp_ds = None
    surface_ds = None

    for ds in datasets:

        vars = list(ds.data_vars)

        if "u10" in vars and "v10" in vars:
            wind_ds = ds

        if "t2m" in vars and "d2m" in vars:
            temp_ds = ds

        if "tp" in vars:
            surface_ds = ds
    
    if wind_ds is None:
        raise Exception("Wind dataset not found")

    if temp_ds is None:
        raise Exception("Temperature dataset not found")

    if surface_ds is None:
        raise Exception("Surface dataset not found")

    timestamp = str(temp_ds.valid_time.values)

    lats = temp_ds.latitude.values
    lons = temp_ds.longitude.values

    records = []
    print("Preparing records...")

    for i, lat in enumerate(lats):
        if not (6 <= lat <= 38):
            continue

        for j, lon in enumerate(lons):
            if not (68 <= lon <= 98):
                continue

            records.append(
                (
                    timestamp,
                    forecast_hour,
                    float(lat),
                    float(lon),
                    float(temp_ds["t2m"].values[i, j]),
                    float(temp_ds["d2m"].values[i, j]),
                    float(wind_ds["u10"].values[i, j]),
                    float(wind_ds["v10"].values[i, j]),
                    float(surface_ds["tp"].values[i, j]),
                    "ECMWF"
                )
            )

    print(f"Prepared {len(records)} rows")

    # ---------------------------------------------
    # Insert into PostgreSQL
    # ---------------------------------------------
    cur = conn.cursor()
    cur.executemany(
        """
        INSERT INTO wildfire.weather_grid
        (
            timestamp,
            forecast_hour,
            lat,
            lon,
            t2m,
            d2m,
            u10,
            v10,
            tp,
            source
        )
        VALUES
        (
            %s, %s, %s, %s, %s, %s, %s, %s, %s, %s
        )
        ON CONFLICT
        (
            timestamp,
            forecast_hour,
            lat,
            lon
        )
        DO NOTHING
        """,
        records
    )

    conn.commit()
    print(f"Inserted forecast_hour={forecast_hour}")
    cur.close()

# =====================================================
# MAIN
# =====================================================
def _active_cycle_date() -> date:
    manifest = read_manifest()
    if manifest and manifest.get("cycle_date"):
        return date.fromisoformat(manifest["cycle_date"])
    return resolve_cycle_date()


def _cycle_files(cycle_date: date) -> list[Path]:
    files = []
    for hour in FORECAST_HOURS:
        path = DATA_DIR / grib_filename(cycle_date, hour)
        if path.is_file():
            files.append(path)
    return files


def main():
    cycle_date = _active_cycle_date()
    files = _cycle_files(cycle_date)

    if not files:
        print(f"No GRIB files found for cycle {cycle_date}.")
        return

    print(f"Loading cycle {cycle_date} ({len(files)} files)")

    conn = db_connect()
    cur = conn.cursor()

    print("Removing old forecast data...")

    cur.execute("""
    TRUNCATE TABLE wildfire.weather_grid
    """)

    conn.commit()

    cur.close()

    for file in files:
        try:
            process_file(file, conn)
        except Exception as e:
            print(f"Error processing {file.name}: {e}")

    conn.close()
    print("\nAll forecast files processed.")


if __name__ == "__main__":
    main()