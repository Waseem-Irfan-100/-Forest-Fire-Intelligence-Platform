from pathlib import Path

DATA_DIR = Path("data/ecmwf")

deleted = 0

for file in DATA_DIR.glob("*.grib2"):
    print(f"Deleting {file.name}")
    file.unlink()
    deleted += 1

for file in DATA_DIR.glob("*.idx"):
    file.unlink(missing_ok=True)

print(f"\nDeleted {deleted} GRIB files")