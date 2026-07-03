from django.http import JsonResponse
from django.contrib.auth import authenticate, login, logout
from django.views.decorators.http import require_http_methods
from .models import CustomUser
from django.core.mail import send_mail
from django.utils.crypto import get_random_string
from .models import CustomUser, OTP
from django.core.cache import cache 
import random 

import json


from django.views.decorators.csrf import csrf_exempt

@csrf_exempt
@require_http_methods(["POST"])
def auth_signup(request):

    try:
        data = json.loads(request.body)

        email = data.get("email", "").strip()
        password = data.get("password", "")
        confirm_password = data.get("confirm_password", "")
        name = data.get("name", "").strip()
        phone = data.get("phone", "").strip()

        if not all([name, email, password, confirm_password, phone]):
            return JsonResponse({
                "error": "Please fill all required fields: Name, Phone, Email, and Password."
            }, status=400)

        if confirm_password != password:
            return JsonResponse({
                "error": "Password Mismatched"
            }, status=400)

        if CustomUser.objects.filter(email=email).exists():
            return JsonResponse({
                "error": "Email already registered"
            }, status=400)

        username = email.split("@")[0]
        otp_code = f"{random.randint(100000, 999999)}"
        
        cache.set(f"signup_{email}", 
                  {"name": name,
                   "phone": phone,
                   "email": email,
                   "affiliation": data.get("affiliation",""),
                   "domain": data.get("domain",""),
                   "password": password,
                   "role": data.get("role","Analyst"),
                   "otp_code": otp_code }, timeout=900
                   )
        
        send_mail(
        subject="LSI Lab India | Email Verification",
        message=f"""
                    Hello,

                    Welcome to LSI Lab India!

                    Thank you for creating an account with us.

                    ==================================================
                            EMAIL VERIFICATION CODE
                    ==================================================

                                    {otp_code}

                    ==================================================

                    This verification code is valid for 15 minutes.

                    For your security:
                    • Do not share this code with anyone.
                    • LSI Lab India will never ask you for this code.
                    • If you did not initiate this signup request, you can safely ignore this email. No account will be created unless this code is verified.

                    Need help?
                    Reply to this email or contact the LSI Lab India support team.

                    Thank you,

                    LSI Lab India
                    Spatial Informatics Lab
                    Indian Institute of Information Technology Hyderabad (IIIT-H)
                    """,
                        from_email=None,
                        recipient_list=[email],
                        fail_silently=False,
                    )
        
        return JsonResponse({
            "requires_otp": True,
            "email": email
        })

    except Exception as e:
        return JsonResponse({
            "error": str(e)
        }, status=500)


@csrf_exempt
@require_http_methods(["POST"])
def auth_login(request):

    try:
        data = json.loads(request.body)

        email = data.get("email")
        password = data.get("password")
        role = data.get("role")

        try:
            user_obj = CustomUser.objects.get(email=email)

        except CustomUser.DoesNotExist:

            return JsonResponse({
                "error": "User not found"
            }, status=401)

        user = authenticate(
            request,
            username=user_obj.username,
            password=password
        )

        if user is None:

            return JsonResponse({
                "error": "Invalid email or password"
            }, status=401)

        login(request, user)

        return JsonResponse({
            "authenticated": True,
            "username": user.get_username(),
            "redirect": "/"
        })

    except Exception as e:

        return JsonResponse({
            "error": str(e)
        }, status=500)


@require_http_methods(["POST"])
def auth_logout(request):

    logout(request)

    return JsonResponse({
        "authenticated": False,
        "redirect": "/login/"
    })


def auth_status(request):

    return JsonResponse({
        "authenticated": request.user.is_authenticated
    })

@csrf_exempt
@require_http_methods(["POST"])
def verify_otp(request):
    try:
        data = json.loads(request.body)
        email = data.get("email")
        code = data.get("code")

        signup_data = cache.get(f"signup_{email}")

        if not signup_data:
            return JsonResponse({"error": "OTP expired or invalid email. Please register again."}, status=400)

        if str(signup_data["otp_code"]) != str(code):
            return JsonResponse({"error": "Invalid verification code."}, status=400)

        user = CustomUser.objects.create_user(
            username=email,
            email=email,
            password=signup_data["password"],
            first_name=signup_data["name"],
            phone=signup_data["phone"],
            affiliation=signup_data["affiliation"],
            domain=signup_data["domain"],
            role=signup_data["role"],
            is_active=True,
            is_verified=True
        )

        cache.delete(f"signup_{email}")

        login(request, user)

        return JsonResponse({
            "authenticated": True,
            "username": user.get_username(),
            "redirect": "/"
        })

    except Exception as e:
        return JsonResponse({"error": str(e)}, status=500)