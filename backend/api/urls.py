from django.urls import path

from . import views

urlpatterns = [
    path("fwi/", views.fwi_forecast, name="fwi_forecast"),
    path("fwi/meta/", views.fwi_meta, name="fwi_meta"),
    path("fires/", views.fires, name="fires"),
    path("auth/status/", views.auth_status, name="auth_status"),
    path("auth/login/", views.auth_login, name="auth_login"),
    path("auth/logout/", views.auth_logout, name="auth_logout"),
    path("fwi-point/", views.fwi_point, name="fwi-point")
]
