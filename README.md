# LSI Lab India: Forest Fire Intelligence Platform

![LSI Lab India](frontend/public/assets/logo.png)

A real-time, highly interactive forest fire intelligence and monitoring platform designed for India's forest divisions. This platform calculates and visualizes **CFFDRS** (Canadian Forest Fire Danger Rating System) fire weather indices using real-time data from **ERA5** (ECMWF) and **NASA FIRMS** satellite data.

The project is built with a focus on delivering scientifically accurate spatial informatics through a beautiful, state-of-the-art, high-performance web interface.

## 🚀 Features

* **Real-time Fire Weather Indices**: Computes 7 unique FWI indices globally at a 0.25° grid resolution.
* **Interactive Spatial Map**: Fast, hardware-accelerated mapping using MapLibre GL JS, visualizing ecoregions and active fire hotspots.
* **NASA FIRMS Integration**: Live tracking of thermal anomalies and fire data.
* **Secure OTP Authentication**: Custom-built email verification system. Users are stored securely in memory via Django Cache during the registration process and are only committed to the database upon 6-digit OTP validation.
* **Stunning UI/UX**: Custom glassmorphism design system featuring seamless, hardware-accelerated dual-video crossfading backgrounds.

## 💻 Tech Stack

### Frontend
* **Framework**: React.js (via Vite)
* **Styling**: Vanilla CSS (CSS Variables, Flexbox/Grid, Glassmorphism)
* **Maps**: MapLibre GL JS
* **Assets**: High-quality MP4 background videos with ping-pong crossfade transitions.

### Backend
* **Framework**: Django & Django REST Framework (Python)
* **Authentication**: Custom OTP-based auth flow using `django.core.mail` (SMTP) and `django.core.cache`.
* **Data Processing**: Python scripts (`calculate_fwi_era5.py`) for processing heavy meteorological datasets.
* **Database**: SQLite (Development) / Ready for PostgreSQL (Production)

## 🛠️ Project Structure

```text
forestfire/
├── backend/                   # Django backend
│   ├── accounts/              # Custom user models, auth, and OTP views
│   ├── forestfire_backend/    # Main Django settings and URLs
│   ├── calculate_fwi_era5.py  # Core CFFDRS mathematical calculations
│   └── manage.py
├── frontend/                  # React frontend
│   ├── public/assets/         # Videos, logos, and ecoregion data
│   ├── src/
│   │   ├── components/        
│   │   │   ├── Auth/          # Beautiful LoginPage with OTP flow
│   │   │   ├── Map/           # MapView component
│   │   │   └── ...
│   │   ├── index.css          # Core design system and utility classes
│   │   └── App.jsx
│   └── package.json
└── README.md
```

## 🔒 Authentication Flow
To prevent database bloat and ensure security, this platform utilizes a custom-built, cache-based registration system:
1. User submits registration details (Name, Phone, Email, Role, Password).
2. Django intercepts the request, generates a secure 6-digit OTP, and stores the user's data temporarily in memory (`django.core.cache`) for 15 minutes.
3. An email is dispatched via SMTP.
4. If the user successfully inputs the OTP, the data is pulled from the cache, the `CustomUser` is permanently created in the database, and the user is authenticated.

## 🌍 Ecoregions
The platform processes data contextually based on ecological regions (ecoregions). Since different biomes (e.g., dry deciduous vs. tropical evergreen) burn differently, the platform uses ecoregion boundaries to provide highly accurate fire risk assessments rather than relying on arbitrary political borders.

---
*Developed by the Spatial Informatics Lab.*
