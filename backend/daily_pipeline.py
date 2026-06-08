import subprocess

print("="*60)
print("STEP 1 : DOWNLOAD ECMWF")
print("="*60)

subprocess.run(
    ["python", "download_ecmwf.py"],
    check=True
)

print("="*60)
print("STEP 2 : ARCHIVE OLD WEATHER")
print("="*60)

subprocess.run(
    ["python", "archive_weather.py"],
    check=True
)

print("="*60)
print("STEP 3 : CLEAN OLD ECMWF FILES")
print("="*60)

subprocess.run(
    ["python", "cleanup_ecmwf.py"],
    check=True
)

print("="*60)
print("STEP 3 : LOAD NEW ECMWF")
print("="*60)

subprocess.run(
    ["python", "load_ecmwf.py"],
    check=True
)

print("="*60)
print("PIPELINE COMPLETE")
print("="*60)