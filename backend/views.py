from django.http import JsonResponse
from django.db import connection

def fwi_summary(request):
    forecast_hour = int(request.GET.get("forecast_hour", 0))

    query = """
    SELECT
        AVG(ffmc) as ffmc,
        AVG(dmc) as dmc,
        AVG(dc) as dc,
        AVG(isi) as isi,
        AVG(bui) as bui,
        AVG(fwi) as fwi,
        AVG(dsr) as dsr
    FROM wildfire.fwi_grid
    WHERE forecast_hour = %s
    """

    with connection.cursor() as cur:
        cur.execute(query, [forecast_hour])
        row = cur.fetchone()

    return JsonResponse({
        "ffmc": round(row[0],2),
        "dmc": round(row[1],2),
        "dc": round(row[2],2),
        "isi": round(row[3],2),
        "bui": round(row[4],2),
        "fwi": round(row[5],2),
        "dsr": round(row[6],2),
    })
