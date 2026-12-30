from __future__ import annotations

from pathlib import Path
from typing import List, Optional

from .yaml_cache import load_yaml_cached
from pydantic import BaseModel, Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class CalendarSource(BaseModel):
    id: str
    name: str
    owner: str
    color: str = "#38bdf8"
    type: str = "ics"  # "ics" | "caldav"
    url: str = ""
    username: Optional[str] = None
    password: Optional[str] = None
    calendar_name: Optional[str] = None  # Optional filter for CalDAV multi-calendar accounts


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    hub_name: str = "Home Hub"
    timezone: str = "America/Los_Angeles"

    # Storage
    db_path: str = "/data/hub.db"
    backup_dir: str = "/data/backups"
    cache_dir: str = "/data/cache"
    calendars_file: str = "/config/calendars.yaml"
    commute_file: str = "/config/commute.yaml"
    stocks_file: str = "/config/stocks.yaml"
    house_file: str = "/config/house.yaml"
    pickup_file: str = "/config/pickup.yaml"
    logos_dir: str = "/config/logos"
    tomtom_api_key: str = ""       # Optional: free TomTom Routing API live traffic (2,500 req/day)
    google_maps_api_key: str = ""  # Optional: Google Maps Distance Matrix live traffic (falls back to free OSRM)

    # MQTT (ADR-002 / PRD-01)
    mqtt_enabled: bool = True
    mqtt_host: str = "mosquitto"
    mqtt_port: int = 1883
    mqtt_username: str = ""
    mqtt_password: str = ""
    pond_stale_minutes: int = 30

    # Primary Weather (Open-Meteo — no API key required)
    weather_location_name: str = "My City"
    weather_lat: float = 37.7749
    weather_lon: float = -122.4194
    weather_units: str = "fahrenheit"  # "fahrenheit" | "celsius"

    # Secondary City Weather Card (Around tab — set name="" to disable)
    secondary_city_name: str = "London"
    secondary_city_lat: float = 51.5072
    secondary_city_lon: float = -0.1276
    secondary_city_timezone: str = "Europe/London"
    secondary_city_tz_abbr: str = "GMT"
    secondary_city_units: str = "celsius"  # "celsius" | "fahrenheit"

    # Family to-do quadrant on the Today view (comma-separated names; colors follow the calendar owners)
    todo_owners: str = "Member A,Member B,Member C,Family"
    todo_princess_owner: str = ""  # this person's square gets an hourly storybook theme
    routine_parent_pin: str = ""  # 4 digits, asked before a finished routine step is undone early; blank = no PIN

    # Refresh cadence (seconds)
    calendar_refresh_seconds: int = 600  # 10 min (PRD-01: 5–10 min)
    weather_refresh_seconds: int = 1800  # 30 min
    winix_refresh_seconds: int = 900     # 15 min
    stocks_refresh_seconds: int = 300    # 5 min, only while the US market is open

    # Winix Smart Air Purifiers (optional — set in .env)
    winix_username: str = ""
    winix_password: str = ""
    winix_names: str = ""               # names to show instead of the Winix app's: "Bed Room=Guest room; Hall=Entry"
    winix_max_filter_hours: int = 6480   # 9 months rated HEPA life (24h * 270d)
    winix_warn_pct: int = 20
    winix_critical_pct: int = 10

    # Dyson Local MQTT Purifier / Heater (e.g. HP04 — optional, set in .env)
    dyson_name: str = "Dyson HP04"
    dyson_host: str = ""
    dyson_serial: str = ""
    dyson_credential: str = ""
    dyson_product_type: str = "527"
    dyson_refresh_seconds: int = 300     # 5 min (100% local LAN MQTT)

    # Shark robot vacuum over local LAN MQTT (optional, read only, no login)
    shark_name: str = "Vacuum"
    shark_host: str = ""
    shark_refresh_seconds: int = 120

    # Lennox iComfort thermostat over Lennox's cloud (optional, read only). Sign in with app/lennox_login.py
    lennox_name: str = "Thermostat"
    lennox_refresh_seconds: int = 300

    # Devices on the home Wi-Fi, listed in Ops-Center (optional)
    lan_router: str = ""                 # the router's address; the hub checks the 254 addresses around it
    devices_refresh_seconds: int = 300

    # Wyze Smart Plug (optional — iPad Pro 40%–70% battery cycling via Shortcuts)
    wyze_email: str = ""
    wyze_password: str = ""
    wyze_key_id: str = ""
    wyze_api_key: str = ""
    wyze_key_created_date: str = ""  # Optional YYYY-MM-DD; Wyze API keys expire 365 days from generation
    wyze_plug_name: str = ""  # Exact nickname (case-insensitive); blank = first plug on account
    wyze_refresh_seconds: int = 300  # Recheck the plug's real state every 5 min

    # Kiosk night mode & hygiene (ADR-004 / PRD-01)
    night_start_hour: int = 22  # 10:00 PM
    night_end_hour: int = 6     # 6:00 AM
    reload_hour: int = 3        # 3:00 AM silent Safari reload

    def load_calendar_sources(self) -> List[CalendarSource]:
        path = Path(self.calendars_file)
        if not path.exists():
            return []
        try:
            raw = load_yaml_cached(path) or {}
        except Exception:
            return []
        items = raw.get("calendars", []) if isinstance(raw, dict) else []
        sources: List[CalendarSource] = []
        for idx, item in enumerate(items):
            if not isinstance(item, dict):
                continue
            if not item.get("enabled", True):
                continue
            item.setdefault("id", f"cal-{idx + 1}")
            item.setdefault("name", item.get("owner", f"Calendar {idx + 1}"))
            item.setdefault("owner", item.get("name", "Family"))
            sources.append(CalendarSource(**item))
        return sources


settings = Settings()
