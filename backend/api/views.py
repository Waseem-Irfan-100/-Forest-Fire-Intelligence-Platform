import csv
import io
import os
from datetime import timezone
from rasterio.transform import rowcol
import numpy as np
import rasterio

import psycopg2
import requests
from django.conf import settings
from django.contrib.auth import authenticate, login, logout
from django.http import FileResponse, Http404, JsonResponse
from django.views.decorators.csrf import ensure_csrf_cookie
from django.views.decorators.http import require_GET, require_http_methods

# ── Forest mask: loaded once at server startup, reused per request ──
_FOREST_MASK_PATH = os.path.join(
    os.path.dirname(__file__), '..', 'data', 'forest_mask.tif'
)
_forest_mask_data      = None   # numpy 2-D array of pixel values
_forest_mask_transform = None   # affine transform (pixel ↔ lat/lon)
_forest_mask_crs       = None
_wgs84_to_mask_crs     = None

try:
    from pyproj import Transformer   # installed as rasterio dependency

    with rasterio.open(_FOREST_MASK_PATH) as _ds:
        _forest_mask_data      = _ds.read(1).astype(np.float32)
        _forest_mask_transform = _ds.transform
        _forest_mask_crs       = _ds.crs
        if _forest_mask_data.max() > 1.0:
            _forest_mask_data = _forest_mask_data / 100.0

    # Your mask is EPSG:7755 (India NSF LCC, metres).
    # All lat/lon clicks must be reprojected before sampling.
    _wgs84_to_mask_crs = Transformer.from_crs(
        "EPSG:4326",        # our coordinates: geographic lat/lon (WGS84)
        _forest_mask_crs,   # mask's CRS: EPSG:7755 projected metres
        always_xy=True      # input order: (lon, lat) → output: (easting, northing)
    )
    print(f"[LSI] Forest mask loaded: {_forest_mask_data.shape}, "
          f"CRS={_forest_mask_crs}, forest_cells={((_forest_mask_data >= 0.1).sum()):,}")
except Exception as _e:
    print(f"[LSI] Forest mask not loaded ({_e}) — FWI grid will be unmasked")


def _get_forest_cover(lat: float, lon: float) -> float:
    """
    Sample forest mask at (lat, lon) AND a 3×3 neighbourhood of ±0.20°.
    Returns the MAXIMUM forest cover within that neighbourhood.

    The ±0.20° radius (~22km) matches the ECMWF 0.25° grid spacing —
    so a click anywhere within one grid cell correctly detects nearby forest,
    even if the exact pixel falls on a road/clearing inside a forest patch.
    """
    if _forest_mask_data is None:
        return -1.0

    RADIUS = 0.10   # degrees — tune this (approx 10km = one full ECMWF cell)

    def _sample_pixel(slat, slon):
        try:
            # Convert WGS84 degrees → mask's projected CRS (metres)
            if _wgs84_to_mask_crs is not None:
                mx, my = _wgs84_to_mask_crs.transform(slon, slat)
            else:
                mx, my = slon, slat   # mask already in WGS84
            r, c = rowcol(_forest_mask_transform, mx, my)
            h, w = _forest_mask_data.shape
            if not (0 <= r < h and 0 <= c < w):
                return 0.0
            return float(np.clip(_forest_mask_data[r, c], 0.0, 1.0))
        except Exception:
            return 0.0


    # Fast path: check center first
    center = _sample_pixel(lat, lon)
    if center >= 0.10:
        return center

    # Neighbourhood: 8 surrounding sample points
    max_val = center
    for dlat in (-RADIUS, 0, RADIUS):
        for dlon in (-RADIUS, 0, RADIUS):
            if dlat == 0 and dlon == 0:
                continue
            val = _sample_pixel(lat + dlat, lon + dlon)
            if val > max_val:
                max_val = val
            if max_val >= 0.10:
                return max_val   # early exit — forest found nearby

    return max_val



# India bounding box: west,south,east,north (no decimals — FIRMS rejects some float forms)
INDIA_BBOX = "68,6,98,38"
FIRMS_AREA_URL = (
    "https://firms.modaps.eosdis.nasa.gov/api/area/csv/"
    "{key}/VIIRS_SNPP_NRT/{bbox}/{days}"
)

FWI_FORECAST_HOURS = (0, 24, 48, 72)
FWI_LABELS = {
    0: "Today (analysis)",
    24: "Day +1",
    48: "Day +2",
    72: "Day +3",
}


def _db_config():
    from ecmwf_config import DB_CONFIG

    return DB_CONFIG


def _firms_api_key():
    return os.getenv("FIRMS_API_KEY") or getattr(settings, "FIRMS_API_KEY", "")


def _fwi_risk_level(fwi: float) -> str:
    if fwi >= 35:
        return "extreme"
    if fwi >= 25:
        return "very_high"
    if fwi >= 15:
        return "high"
    if fwi >= 5:
        return "moderate"
    return "low"


def _fwi_color(fwi: float) -> str:
    if fwi >= 35:
        return "#dc2626"
    if fwi >= 25:
        return "#ea580c"
    if fwi >= 15:
        return "#ca8a04"
    if fwi >= 5:
        return "#65a30d"
    return "#2563eb"


@require_GET
def fwi_meta(request):
    """Available forecast horizons and national-mean indices."""
    try:
        forecast_hour = int(request.GET.get("forecast_hour", 0))
    except (TypeError, ValueError):
        return JsonResponse({"error": "invalid forecast_hour"}, status=400)

    if forecast_hour not in FWI_FORECAST_HOURS:
        return JsonResponse({"error": "unsupported forecast_hour"}, status=400)

    try:
        conn = psycopg2.connect(**_db_config())
        cur = conn.cursor()

        cur.execute(
            """
            SELECT DISTINCT forecast_hour, timestamp
            FROM wildfire.fwi_grid
            ORDER BY forecast_hour
            """
        )
        available = [
            {
                "forecast_hour": int(row[0]),
                "label": FWI_LABELS.get(int(row[0]), f"+{row[0]}h"),
                "valid_time": row[1].astimezone(timezone.utc).isoformat()
                if row[1]
                else None,
            }
            for row in cur.fetchall()
            if int(row[0]) in FWI_FORECAST_HOURS
        ]

        cur.execute(
            """
            SELECT
                AVG(ffmc), AVG(dmc), AVG(dc),
                AVG(isi), AVG(bui), AVG(fwi), AVG(dsr),
                MAX(timestamp)
            FROM wildfire.fwi_grid
            WHERE forecast_hour = %s
            """,
            (forecast_hour,),
        )
        row = cur.fetchone()
        cur.close()
        conn.close()
    except psycopg2.Error as exc:
        return JsonResponse({"error": str(exc)}, status=500)

    if not row or row[-1] is None:
        return JsonResponse(
            {
                "forecast_hour": forecast_hour,
                "available": available,
                "indices": None,
                "updated": None,
            }
        )

    indices = {
        "ffmc": round(float(row[0]), 1),
        "dmc": round(float(row[1]), 1),
        "dc": round(float(row[2]), 1),
        "isi": round(float(row[3]), 1),
        "bui": round(float(row[4]), 1),
        "fwi": round(float(row[5]), 1),
        "dsr": round(float(row[6]), 1),
    }
    updated = row[7].astimezone(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")

    return JsonResponse(
        {
            "forecast_hour": forecast_hour,
            "label": FWI_LABELS.get(forecast_hour, f"+{forecast_hour}h"),
            "available": available,
            "indices": indices,
            "updated": updated,
        }
    )


@require_GET
def fwi_forecast(request):
    """GeoJSON grid of FWI values for a forecast horizon."""
    try:
        forecast_hour = int(request.GET.get("forecast_hour", 0))
    except (TypeError, ValueError):
        return JsonResponse({"error": "invalid forecast_hour"}, status=400)

    if forecast_hour not in FWI_FORECAST_HOURS:
        return JsonResponse({"error": "unsupported forecast_hour"}, status=400)

    try:
        conn = psycopg2.connect(**_db_config())
        cur = conn.cursor()
        cur.execute(
            """
            SELECT lat, lon, ffmc, dmc, dc, isi, bui, fwi, dsr, timestamp
            FROM wildfire.fwi_grid
            WHERE forecast_hour = %s
            """,
            (forecast_hour,),
        )
        rows = cur.fetchall()
        cur.close()
        conn.close()
    except psycopg2.Error as exc:
        return JsonResponse({"error": str(exc)}, status=500)

    FOREST_THRESHOLD = 0.10

    features = []
    for lat, lon, ffmc, dmc, dc, isi, bui, fwi, dsr, ts in rows:
        fwi_val      = float(fwi or 0)
        forest_cover = _get_forest_cover(float(lat), float(lon))

        # Skip non-forest cells (forest_cover < 0 means mask not loaded → include all)
        if forest_cover >= 0 and forest_cover < FOREST_THRESHOLD:
            continue

        features.append(
            {
                "type": "Feature",
                "geometry": {"type": "Point", "coordinates": [float(lon), float(lat)]},
                "properties": {
                    "lat":          float(lat),
                    "lon":          float(lon),
                    "ffmc":         float(ffmc or 0),
                    "dmc":          float(dmc or 0),
                    "dc":           float(dc or 0),
                    "isi":          float(isi or 0),
                    "bui":          float(bui or 0),
                    "fwi":          fwi_val,
                    "dsr":          float(dsr or 0),
                    "risk":         _fwi_risk_level(fwi_val),
                    "color":        _fwi_color(fwi_val),
                    "forest_cover": round(forest_cover, 2),
                    "valid_time":   ts.astimezone(timezone.utc).isoformat() if ts else None,
                },
            }
        )


    return JsonResponse(
        {
            "type": "FeatureCollection",
            "forecast_hour": forecast_hour,
            "label": FWI_LABELS.get(forecast_hour, f"+{forecast_hour}h"),
            "count": len(features),
            "features": features,
        }
    )


@require_GET
def fires(request):
    """Proxy NASA FIRMS hotspots; API key stays on the server."""
    api_key = _firms_api_key()
    if not api_key:
        return JsonResponse(
            {"error": "FIRMS_API_KEY is not configured in backend/.env"},
            status=500,
        )

    url = FIRMS_AREA_URL.format(key=api_key, bbox=INDIA_BBOX, days=1)

    try:
        response = requests.get(url, timeout=30)
        response.raise_for_status()
    except requests.RequestException as exc:
        return JsonResponse({"error": str(exc)}, status=502)

    text = response.text.strip()
    if not text:
        return JsonResponse([], safe=False)

    reader = csv.DictReader(io.StringIO(text))
    rows = list(reader)
    return JsonResponse(rows, safe=False)


def _frontend_path(*parts):
    return settings.FRONTEND_DIR.joinpath(*parts)


def _serve_frontend_file(relative_path, content_type="text/html"):
    path = _frontend_path(relative_path)
    if not path.is_file():
        raise Http404(f"Missing frontend file: {relative_path}")
    return FileResponse(path.open("rb"), content_type=content_type)


@ensure_csrf_cookie
@require_GET
def dashboard_page(request):
    return _serve_frontend_file("dashboard.html")


@ensure_csrf_cookie
@require_GET
def login_page(request):
    return _serve_frontend_file("login.html")


@require_http_methods(["GET"])
def auth_status(request):
    user = request.user
    if user.is_authenticated:
        return JsonResponse(
            {
                "authenticated": True,
                "username": user.get_username(),
                "email": getattr(user, "email", "") or "",
            }
        )
    return JsonResponse({"authenticated": False})


@require_http_methods(["POST"])
def auth_login(request):
    import json

    from django.contrib.auth import get_user_model

    try:
        body = json.loads(request.body.decode("utf-8") or "{}")
    except json.JSONDecodeError:
        body = {}

    username = (body.get("username") or body.get("email") or "").strip()
    password = body.get("password") or ""

    if not username or not password:
        return JsonResponse({"error": "Email and password are required."}, status=400)

    user = authenticate(request, username=username, password=password)
    if user is None and "@" in username:
        User = get_user_model()
        try:
            account = User.objects.get(email__iexact=username)
            user = authenticate(
                request, username=account.get_username(), password=password
            )
        except User.DoesNotExist:
            user = None

    if user is None:
        return JsonResponse({"error": "Invalid email or password."}, status=401)

    login(request, user)
    return JsonResponse(
        {
            "authenticated": True,
            "username": user.get_username(),
            "redirect": "/",
        }
    )


@require_http_methods(["POST"])
def auth_logout(request):
    logout(request)
    return JsonResponse({"authenticated": False, "redirect": "/login/"})


@require_GET
def fwi_point(request):

    try:
        lat = float(request.GET["lat"])
        lon = float(request.GET["lon"])
        forecast_hour = int(request.GET.get("forecast_hour", 0))
    except (KeyError, ValueError):
        return JsonResponse(
            {"error": "invalid coordinates"},
            status=400
        )

    try:
        conn = psycopg2.connect(**_db_config())
        cur = conn.cursor()

        cur.execute(
            """
            SELECT lat, lon, ffmc, dmc, dc, isi, bui, fwi, dsr
            FROM wildfire.fwi_grid
            WHERE forecast_hour = %s
            ORDER BY POWER(lat - %s, 2) + POWER(lon - %s, 2)
            LIMIT 1
            """,
            (forecast_hour, lat, lon)
        )


        row = cur.fetchone()

        cur.close()
        conn.close()

    except psycopg2.Error as exc:
        return JsonResponse(
            {"error": str(exc)},
            status=500
        )

    if not row:
        return JsonResponse(
            {"error": "No FWI data found"},
            status=404
        )

    # Sample forest mask at the EXACT point the user clicked
    clicked_forest_cover = _get_forest_cover(lat, lon)

    return JsonResponse({
        "clicked_lat":           lat,
        "clicked_lon":           lon,
        "clicked_forest_cover":  round(clicked_forest_cover, 3),
        # -1.0 means mask not loaded (don't block)
        # 0.0  means confirmed non-forest (city, ocean, bare land)
        # >0.1 means forested
        "lat":  float(row[0]),
        "lon":  float(row[1]),
        "ffmc": float(row[2]),
        "dmc":  float(row[3]),
        "dc":   float(row[4]),
        "isi":  float(row[5]),
        "bui":  float(row[6]),
        "fwi":  float(row[7]),
        "dsr":  float(row[8]),
    })
