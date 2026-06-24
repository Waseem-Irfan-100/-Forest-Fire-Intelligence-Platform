import cdsapi
import os
from dotenv import load_dotenv

from datetime import datetime, timedelta

target_date = datetime.utcnow() - timedelta(days=6)

load_dotenv()

client = cdsapi.Client(
    url=os.getenv("CDS_URL"),
    key=os.getenv("CDS_KEY")
)


year = str(target_date.year)
month = f"{target_date.month:02d}"
day = f"{target_date.day:02d}"


# Create filename: era5_20260528_1200.grib
date_file = f"{year}{month}{day}"
output_file = rf"D:\Projects\forestfire\backend\data\era5\era5_{date_file}.grib"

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
    "time": ["00:00","01:00","02:00","03:00",
        "04:00","05:00","06:00","07:00",
        "08:00","09:00","10:00","11:00",
        "12:00","13:00","14:00","15:00",
        "16:00","17:00","18:00","19:00",
        "20:00","21:00","22:00","23:00" ],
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