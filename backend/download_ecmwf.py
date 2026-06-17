"""
Download ECMWF IFS 0.25° operational GRIB2 files for the active cycle.

- Before 13:40 IST (or if today's files are not on the server yet), uses yesterday's 00Z.
- Skips download when the cycle is already complete in PostgreSQL or valid GRIBs exist.
- Downloads missing files in parallel with large chunks for better throughput.
"""
from __future__ import annotations

import sys
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import date, datetime, timedelta
from pathlib import Path

import cfgrib
import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

from ecmwf_config import (
    DATA_DIR,
    FORECAST_HOURS,
    IST,
    MIN_GRIB_MB,
    PUBLICATION_CUTOFF,
    build_pipeline_manifest,
    db_connect,
    grib_filename,
    grib_url,
    local_grib_complete,
    resolve_cycle_date,
    weather_cycle_complete,
    write_manifest,
)

MAX_RETRIES = 3
CHUNK_BYTES = 4 * 1024 * 1024
MAX_WORKERS = len(FORECAST_HOURS)

_session: requests.Session | None = None


def _get_session() -> requests.Session:
    global _session
    if _session is not None:
        return _session

    session = requests.Session()
    retries = Retry(
        total=4,
        backoff_factor=1.5,
        status_forcelist=[500, 502, 503, 504],
        allowed_methods=["GET", "HEAD"],
    )
    adapter = HTTPAdapter(
        max_retries=retries,
        pool_connections=MAX_WORKERS,
        pool_maxsize=MAX_WORKERS,
    )
    session.mount("https://", adapter)
    session.headers.update({"User-Agent": "forestfire-pipeline/1.0"})
    _session = session
    return session


def validate_size(path: Path) -> bool:
    size_mb = path.stat().st_size / (1024 * 1024)
    print(f"  Size: {size_mb:.2f} MB")
    return size_mb > MIN_GRIB_MB


def validate_grib(path: Path) -> bool:
    try:
        datasets = cfgrib.open_datasets(str(path))
        ok = len(datasets) > 0
        if ok:
            print(f"  GRIB valid ({len(datasets)} datasets)")
        return ok
    except Exception as exc:
        print(f"  GRIB validation failed: {exc}")
        return False


def remote_available(cycle_date: date, hour: int) -> bool:
    url = grib_url(cycle_date, hour)
    try:
        resp = _get_session().head(url, timeout=(10, 30), allow_redirects=True)
        if resp.status_code == 200:
            return True
        if resp.status_code == 404:
            return False
        # Some servers reject HEAD; fall back to a tiny ranged GET.
        resp = _get_session().get(
            url,
            headers={"Range": "bytes=0-0"},
            timeout=(10, 30),
            stream=True,
        )
        return resp.status_code in (200, 206)
    except requests.RequestException:
        return False


def resolve_target_cycle() -> date:
    now_ist = datetime.now(IST)
    candidate = resolve_cycle_date(now_ist)
    print(f"Local time (IST): {now_ist.strftime('%Y-%m-%d %H:%M')}")
    print(f"Publication cutoff: {PUBLICATION_CUTOFF.strftime('%H:%M')} IST")

    if remote_available(candidate, 0):
        print(f"Using cycle date: {candidate.isoformat()}")
        return candidate

    yesterday = candidate - timedelta(days=1)
    if remote_available(yesterday, 0):
        print(
            f"Today's cycle not on server yet — falling back to {yesterday.isoformat()}"
        )
        return yesterday

    print(
        f"WARNING: neither {candidate} nor {yesterday} 0h file is reachable; "
        f"keeping {candidate} and retrying download."
    )
    return candidate


def _download_bytes(url: str, save_path: Path) -> None:
    session = _get_session()
    with session.get(url, stream=True, timeout=(15, 600)) as resp:
        resp.raise_for_status()
        total = int(resp.headers.get("content-length", 0))
        downloaded = 0
        with save_path.open("wb") as handle:
            for chunk in resp.iter_content(chunk_size=CHUNK_BYTES):
                if not chunk:
                    continue
                handle.write(chunk)
                downloaded += len(chunk)
                if total:
                    pct = downloaded / total * 100
                    print(f"\r  {pct:5.1f}%", end="", flush=True)
    print()


def download_one(cycle_date: date, hour: int) -> bool:
    filename = grib_filename(cycle_date, hour)
    save_path = DATA_DIR / filename
    url = grib_url(cycle_date, hour)

    if save_path.is_file() and validate_size(save_path) and validate_grib(save_path):
        print(f"SKIP (valid local): {filename}")
        return True

    for attempt in range(1, MAX_RETRIES + 1):
        print(f"\n{'=' * 60}\n{filename}  attempt {attempt}/{MAX_RETRIES}")
        try:
            if not remote_available(cycle_date, hour):
                print(f"  Not on server (404): {url}")
                save_path.unlink(missing_ok=True)
                break

            _download_bytes(url, save_path)

            if not validate_size(save_path):
                print("  Invalid file size")
                save_path.unlink(missing_ok=True)
                continue

            if not validate_grib(save_path):
                print("  Corrupt GRIB")
                save_path.unlink(missing_ok=True)
                continue

            print("  OK")
            return True

        except Exception as exc:
            print(f"  Download failed: {exc}")
            save_path.unlink(missing_ok=True)

    print(f"FAILED: {filename}")
    return False


def download_cycle(cycle_date: date) -> int:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    def _on_disk(path: Path) -> bool:
        return path.is_file() and path.stat().st_size >= MIN_GRIB_MB * 1024 * 1024

    missing = [
        hour
        for hour in FORECAST_HOURS
        if not _on_disk(DATA_DIR / grib_filename(cycle_date, hour))
    ]

    if not missing:
        print("All GRIB files already present and valid on disk.")
        return len(FORECAST_HOURS)

    print(f"Downloading {len(missing)} file(s) with {MAX_WORKERS} workers …")

    success = 0
    with ThreadPoolExecutor(max_workers=MAX_WORKERS) as pool:
        futures = {
            pool.submit(download_one, cycle_date, hour): hour for hour in missing
        }
        for future in as_completed(futures):
            hour = futures[future]
            try:
                if future.result():
                    success += 1
            except Exception as exc:
                print(f"Forecast {hour}h error: {exc}")

    already = len(FORECAST_HOURS) - len(missing)
    return already + success


def main() -> int:
    print("=" * 60)
    print("ECMWF DOWNLOAD")
    print("=" * 60)

    cycle_date = resolve_target_cycle()
    conn = db_connect()

    manifest = build_pipeline_manifest(cycle_date, conn)
    conn.close()

    if manifest["weather_in_db"]:
        print(f"Cycle {cycle_date} already complete in weather_grid — skip download.")
        manifest["skip_download"] = True
        write_manifest(manifest)
        return 0

    if local_grib_complete(cycle_date):
        print(f"Valid local GRIBs for {cycle_date} — skip download.")
        manifest["skip_download"] = True
        manifest["grib_on_disk"] = True
        write_manifest(manifest)
        return 0

    manifest["skip_download"] = False
    write_manifest(manifest)

    ok = download_cycle(cycle_date)
    print(f"\n{'=' * 60}\nCompleted {ok}/{len(FORECAST_HOURS)} files")

    conn = db_connect()
    manifest = build_pipeline_manifest(cycle_date, conn)
    manifest["skip_download"] = ok == len(FORECAST_HOURS)
    conn.close()
    write_manifest(manifest)

    return 0 if ok == len(FORECAST_HOURS) else 1


if __name__ == "__main__":
    sys.exit(main())
