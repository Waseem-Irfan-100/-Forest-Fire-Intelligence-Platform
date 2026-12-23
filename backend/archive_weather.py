import os
import psycopg2

DB_CONFIG = {
    "dbname": "forestfiredb",
    "user": os.getenv("DB_USER", "postgres"),
    "password": os.getenv("DB_PASSWORD", ""),
    "host": os.getenv("DB_HOST", "localhost"),
    "port": os.getenv("DB_PORT", "5433")
}

conn = psycopg2.connect(**DB_CONFIG)
cur = conn.cursor()

print("Archiving existing 0h data...")

cur.execute("""
INSERT INTO wildfire.weather_archive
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
SELECT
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
FROM wildfire.weather_grid
WHERE forecast_hour IN (0,21)
            
ON CONFLICT
(
    timestamp,
    forecast_hour,
    lat,
    lon
)
DO NOTHING
""")

conn.commit()

print("Archive completed")

cur.close()
conn.close()