import cdsapi
import os
from dotenv import load_dotenv

load_dotenv()

client = cdsapi.Client(
    url=os.getenv("CDS_URL"),
    key=os.getenv("CDS_KEY")
)


dataset = "reanalysis-era5-single-levels"
request = {
    "product_type": ["reanalysis"],
    "variable": [
        "10m_u_component_of_wind",
        "10m_v_component_of_wind",
        "2m_dewpoint_temperature",
        "2m_temperature",
        "mean_sea_level_pressure",
        "mean_wave_direction",
        "mean_wave_period",
        "sea_surface_temperature",
        "significant_height_of_combined_wind_waves_and_swell",
        "surface_pressure",
        "total_precipitation"
    ],
    "year": ["2026"],
    "month": ["05"],
    "day": ["28"],
    "time": [
        "12:00"
    ],
    "data_format": "grib",
    "download_format": "unarchived",
    "area": [38, 68, 6, 98]
}

client.retrieve(dataset, request, "era5_india_may2026.grib")
print("Download complete!")