from django.urls import path
from .views import auth_signup

urlpatterns = [
    path("api/auth/signup/", auth_signup),
]