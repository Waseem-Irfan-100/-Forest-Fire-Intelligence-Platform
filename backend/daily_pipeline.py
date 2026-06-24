import json
import subprocess
import sys
from pathlib import Path

from ecmwf_config import MANIFEST_PATH, read_manifest, resolve_cycle_date, write_manifest
from ecmwf_config import build_pipeline_manifest, db_connect


def _refresh_manifest() -> dict:
    conn = db_connect()
    cycle = resolve_cycle_date()
    manifest = build_pipeline_manifest(cycle, conn)
    conn.close()
    write_manifest(manifest)
    return manifest


def _run_step(label: str, script: str) -> None:
    print("=" * 60)
    print(label)
    print("=" * 60)
    subprocess.run([sys.executable, script], check=True)


def main() -> None:
    manifest = _refresh_manifest()
    print(f"Pipeline manifest: {json.dumps(manifest, indent=2)}")

    if manifest.get("weather_in_db") and manifest.get("fwi_in_db"):
        print("Cycle already complete in database — nothing to do.")
        return

    if not manifest.get("skip_download"):
        _run_step("STEP 1 : DOWNLOAD ECMWF", "download_ecmwf.py")
        manifest = read_manifest() or manifest

    if not manifest.get("skip_archive"):
        _run_step("STEP 2 : ARCHIVE OLD WEATHER", "archive_weather.py")
    else:
        print("=" * 60)
        print("STEP 2 : ARCHIVE OLD WEATHER — SKIPPED")
        print("=" * 60)

    if not manifest.get("skip_load"):
        _run_step("STEP 3 : LOAD NEW ECMWF", "load_ecmwf.py")
    else:
        print("=" * 60)
        print("STEP 3 : LOAD NEW ECMWF — SKIPPED")
        print("=" * 60)

    if not manifest.get("skip_fwi"):
        _run_step("STEP 4 : CALCULATE FWI", "calculate_fwi_ecmwf.py")
    else:
        print("=" * 60)
        print("STEP 4 : CALCULATE FWI — SKIPPED")
        print("=" * 60)

    _run_step("STEP 5 : CLEAN ECMWF FILES", "cleanup_ecmwf.py")

    print("=" * 60)
    print("PIPELINE COMPLETE")
    print("=" * 60)


if __name__ == "__main__":
    main()
