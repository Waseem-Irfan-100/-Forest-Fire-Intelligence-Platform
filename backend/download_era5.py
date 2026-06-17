import cdsapi
import os
from dotenv import load_dotenv

load_dotenv()

client = cdsapi.Client(
    url=os.getenv("CDS_URL"),
    key=os.getenv("CDS_KEY")
)

# Request date/time
year = "2026"
month = "05"
day = "28"
hour = "12:00"

# Create filename: era5_20260528_1200.grib
date_hour = f"{year}{month}{day}_{hour.replace(':', '')}"
output_file = rf"D:\Projects\forestfire\backend\data\era5\era5_{date_hour}.grib"

dataset = "reanalysis-era5-single-levels"

request = {
    "product_type": ["reanalysis"],
    "variable": [
        "2m_temperature",
        "2m_dewpoint_temperature",
        "10m_u_component_of_wind",
        "10m_v_component_of_wind",
        "total_precipitation"
    ],
    "year": [year],
    "month": [month],
    "day": [day],
    "time": [hour],
    "data_format": "grib",
    "download_format": "unarchived",
    "area": [38, 68, 6, 98]
}

client.retrieve(
    dataset,
    request,
    output_file
)

print(f"Downloaded: {output_file}")