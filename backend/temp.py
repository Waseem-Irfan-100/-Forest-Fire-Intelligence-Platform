import os
import psycopg2

conn = psycopg2.connect(
    host="localhost",
    database="wildfire",
    user="postgres",
    password=os.getenv("DB_PASSWORD", "")
)

cur = conn.cursor()

print("Removing old 6h, 12h, 18h, 21h records...")

cur.execute("""
DELETE FROM wildfire.weather_grid
WHERE forecast_hour IN (6, 12, 18, 21)
""")

conn.commit()

for fh in [6, 12, 18]:

    print(f"Creating {fh}h records...")

    cur.execute("""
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
    SELECT
        timestamp,
        %s,
        lat,
        lon,
        t2m,
        d2m,
        u10,
        v10,
        tp,
        source
    FROM wildfire.weather_grid
    WHERE forecast_hour = 0
    """, (fh,))

    conn.commit()

cur.execute("""
SELECT forecast_hour,
       COUNT(*)
FROM wildfire.weather_grid
GROUP BY forecast_hour
ORDER BY forecast_hour
""")

print("\nSummary:")
for row in cur.fetchall():
    print(row)

cur.close()
conn.close()

print("\nDone.")