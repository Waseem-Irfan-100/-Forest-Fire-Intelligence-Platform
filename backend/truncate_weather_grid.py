import os
import psycopg2

conn = psycopg2.connect(
    dbname="forestfiredb",
    user="postgres",
    password=os.getenv("DB_PASSWORD", ""),
    host="localhost",
    port="5433"
)

cur = conn.cursor()

cur.execute("""
TRUNCATE TABLE wildfire.weather_grid
""")

conn.commit()

print("weather_grid truncated")

cur.close()
conn.close()