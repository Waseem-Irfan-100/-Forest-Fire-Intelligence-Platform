from django.urls import path
from . import views

urlpatterns = [
    path("api/auth/signup/", views.auth_signup, name='auth_signup'),
    path('api/auth/login/', views.auth_login, name='auth_login'),
    path('api/auth/logout/', views.auth_logout, name='auth_logout'),
    path('api/auth/status/', views.auth_status, name='auth_status'),
    path('api/auth/verify-otp/', views.verify_otp, name='verify_otp'),
]
