from django.db import models
from django.contrib.auth.models import AbstractUser
from django.db import models


class CustomUser(AbstractUser):

    phone = models.CharField(
        max_length=20,
        blank=True
    )

    affiliation = models.CharField(
        max_length=255,
        blank=True
    )

    domain = models.CharField(
        max_length=255,
        blank=True
    )

    is_verified = models.BooleanField(
        default = False
    )
    def __str__(self):
        return self.email
    
    ROLE_CHOICES = [

        ("analyst", "Analyst"),

        ("range_officer", "Range Officer"),

        ("researcher", "Researcher"),
    ]

    role = models.CharField(
        max_length=50,
        choices=ROLE_CHOICES,
        default="researcher"
    )

class OTP(models.Model):
    user = models.OneToOneField(CustomUser, on_delete=models.CASCADE )
    code = models.CharField(max_length=6)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"{self.user.email} - {self.code}"