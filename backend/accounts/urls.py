from django.urls import path

from .views import (
    login_page,
    dashboard_page,
    auth_signup,
    auth_login,
    auth_logout,
    auth_status
)

urlpatterns = [

    path(
        "api/auth/signup/",
        auth_signup
    ),

    path(
        "",
        dashboard_page
    ),

    path(
        "login/",
        login_page
    ),
    path(
        "dashboard/",
        dashboard_page
    )
]