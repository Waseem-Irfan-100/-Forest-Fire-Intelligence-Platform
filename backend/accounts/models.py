from django.db import models
from django.contrib.auth.models import AbstractUser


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