from datetime import datetime, UTC
from pathlib import Path
import requests
import cfgrib
import os
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

# =====================================================
# CONFIG
# =====================================================

MAX_RETRIES = 3

today = datetime.now(UTC).strftime("%Y%m%d")

base = (
    f"https://data.ecmwf.int/"
    f"forecasts/{today}/00z/ifs/0p25/oper"
)

hours = [0, 24, 48, 72]

save_dir = Path("data/ecmwf")
save_dir.mkdir(parents=True, exist_ok=True)

# =====================================================
# SESSION
# =====================================================

session = requests.Session()

retries = Retry(
    total=5,
    backoff_factor=2,
    status_forcelist=[
        500,
        502,
        503,
        504
    ]
)

session.mount(
    "https://",
    HTTPAdapter(max_retries=retries)
)

# =====================================================
# VALIDATE FILE SIZE
# =====================================================

def validate_size(path):

    size_mb = (
        path.stat().st_size
        / (1024 * 1024)
    )

    print(
        f"Size: {size_mb:.2f} MB"
    )

    return size_mb > 50


# =====================================================
# VALIDATE GRIB
# =====================================================

def validate_grib(path):

    try:

        datasets = cfgrib.open_datasets(
            str(path)
        )

        if len(datasets) == 0:
            return False

        print(
            f"GRIB valid "
            f"({len(datasets)} datasets)"
        )

        return True

    except Exception as e:

        print(
            "GRIB validation failed:",
            e
        )

        return False


# =====================================================
# DOWNLOAD ONE FILE
# =====================================================

def download_file(hour):

    filename = (
        f"{today}000000-"
        f"{hour}h-oper-fc.grib2"
    )

    url = f"{base}/{filename}"

    save_path = save_dir / filename

    for attempt in range(
        1,
        MAX_RETRIES + 1
    ):

        print("\n" + "=" * 60)
        print(
            f"Downloading {filename}"
        )
        print(
            f"Attempt "
            f"{attempt}/{MAX_RETRIES}"
        )

        try:

            with session.get(
                url,
                stream=True,
                timeout=(30, 300)
            ) as r:

                r.raise_for_status()

                total_size = int(
                    r.headers.get(
                        "content-length",
                        0
                    )
                )

                downloaded = 0

                with open(
                    save_path,
                    "wb"
                ) as f:

                    for chunk in r.iter_content(
                        chunk_size=1024*1024
                    ):

                        if chunk:

                            f.write(chunk)

                            downloaded += len(chunk)

                            if total_size:

                                percent = (
                                    downloaded
                                    / total_size
                                    * 100
                                )

                                print(
                                    f"\r"
                                    f"{percent:.1f}% ",
                                    end=""
                                )

            print(
                "\nDownload completed"
            )

            # -------------------------
            # Validate Size
            # -------------------------

            if not validate_size(
                save_path
            ):

                print(
                    "Invalid file size"
                )

                save_path.unlink(
                    missing_ok=True
                )

                continue

            # -------------------------
            # Validate GRIB
            # -------------------------

            if not validate_grib(
                save_path
            ):

                print(
                    "Corrupt GRIB"
                )

                save_path.unlink(
                    missing_ok=True
                )

                continue

            print(
                "Validation successful"
            )

            return True

        except Exception as e:

            print(
                "\nDownload failed:"
            )

            print(e)

            save_path.unlink(
                missing_ok=True
            )

    print(
        f"\nFAILED: {filename}"
    )

    return False


# =====================================================
# MAIN
# =====================================================

from concurrent.futures import ThreadPoolExecutor
from concurrent.futures import as_completed

if __name__ == "__main__":

    success = 0

    with ThreadPoolExecutor(
        max_workers=4
    ) as executor:

        futures = {
            executor.submit(
                download_file,
                hour
            ): hour
            for hour in hours
        }

        for future in as_completed(
            futures
        ):

            hour = futures[future]

            try:

                result = future.result()

                if result:
                    success += 1

            except Exception as e:

                print(
                    f"Forecast "
                    f"{hour}h failed:"
                )

                print(e)

    print("\n" + "=" * 60)

    print(
        f"Completed "
        f"{success}/{len(hours)} files"
    )