from __future__ import annotations

import json
import logging
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional
from zoneinfo import ZoneInfo

import httpx

from .config import Settings

logger = logging.getLogger("hub.weather")

WMO_CODES: Dict[int, Dict[str, str]] = {
    0: {"label": "Clear", "icon": "sun"},
    1: {"label": "Mostly Clear", "icon": "sun-cloud"},
    2: {"label": "Partly Cloudy", "icon": "sun-cloud"},
    3: {"label": "Overcast", "icon": "cloud"},
    45: {"label": "Fog", "icon": "fog"},
    48: {"label": "Fog", "icon": "fog"},
    51: {"label": "Light Drizzle", "icon": "rain"},
    53: {"label": "Drizzle", "icon": "rain"},
    55: {"label": "Heavy Drizzle", "icon": "rain"},
    61: {"label": "Light Rain", "icon": "rain"},
    63: {"label": "Rain", "icon": "rain"},
    65: {"label": "Heavy Rain", "icon": "rain"},
    71: {"label": "Light Snow", "icon": "snow"},
    80: {"label": "Showers", "icon": "rain"},
    81: {"label": "Showers", "icon": "rain"},
    82: {"label": "Heavy Showers", "icon": "rain"},
    95: {"label": "Thunderstorm", "icon": "storm"},
}


class WeatherService:
    """Zero-API-key local weather via Open-Meteo with local disk cache."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.cache_file = Path(settings.cache_dir) / "weather_cache.json"
        self.cache_file.parent.mkdir(parents=True, exist_ok=True)
        self._latest: Optional[Dict[str, Any]] = self._load_cache()

    def _load_cache(self) -> Optional[Dict[str, Any]]:
        if self.cache_file.exists():
            try:
                return json.loads(self.cache_file.read_text(encoding="utf-8"))
            except Exception:
                return None
        return None

    def get_cached(self) -> Dict[str, Any]:
        if self._latest:
            return self._latest
        return {
            "location": self.settings.weather_location_name,
            "units": "°F" if self.settings.weather_units == "fahrenheit" else "°C",
            "current": None,
            "daily": [],
            "synced_at_utc": None,
        }

    async def refresh(self) -> Dict[str, Any]:
        unit = "fahrenheit" if self.settings.weather_units.lower() == "fahrenheit" else "celsius"
        params = {
            "latitude": self.settings.weather_lat,
            "longitude": self.settings.weather_lon,
            "current": "temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m",
            "hourly": "temperature_2m,weather_code,precipitation_probability",
            "daily": "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,uv_index_max,wind_speed_10m_max,wind_gusts_10m_max",
            "temperature_unit": unit,
            "wind_speed_unit": "mph" if unit == "fahrenheit" else "kmh",
            "timezone": self.settings.timezone,
            "forecast_days": 5,
        }
        try:
            async with httpx.AsyncClient(timeout=15.0) as client:
                resp = await client.get("https://api.open-meteo.com/v1/forecast", params=params)
                resp.raise_for_status()
                data = resp.json()
        except Exception as exc:
            logger.warning("Weather fetch failed: %s", exc)
            return self.get_cached()

        cur = data.get("current") or {}
        code = int(cur.get("weather_code", 0))
        meta = WMO_CODES.get(code, {"label": "Cloudy", "icon": "cloud"})

        daily_raw = data.get("daily") or {}
        dates = daily_raw.get("time") or []
        codes = daily_raw.get("weather_code") or []
        highs = daily_raw.get("temperature_2m_max") or []
        lows = daily_raw.get("temperature_2m_min") or []
        precips = daily_raw.get("precipitation_probability_max") or []
        uvs = daily_raw.get("uv_index_max") or []
        winds = daily_raw.get("wind_speed_10m_max") or []
        gusts = daily_raw.get("wind_gusts_10m_max") or []

        daily = []
        for i in range(len(dates)):
            c = int(codes[i]) if i < len(codes) else 0
            dm = WMO_CODES.get(c, {"label": "Cloudy", "icon": "cloud"})
            daily.append(
                {
                    "date": dates[i],
                    "high": round(highs[i]) if i < len(highs) else None,
                    "low": round(lows[i]) if i < len(lows) else None,
                    "precip_pct": precips[i] if i < len(precips) else 0,
                    "uv_max": round(uvs[i], 1) if i < len(uvs) and uvs[i] is not None else None,
                    "wind_max": round(winds[i]) if i < len(winds) and winds[i] is not None else None,
                    "gust_max": round(gusts[i]) if i < len(gusts) and gusts[i] is not None else None,
                    "label": dm["label"],
                    "icon": dm["icon"],
                }
            )

        # Pick next +1h, +2h, +4h, +8h, +12h forecast slots relative to local time
        hourly_raw = data.get("hourly") or {}
        h_times = hourly_raw.get("time") or []
        h_temps = hourly_raw.get("temperature_2m") or []
        h_codes = hourly_raw.get("weather_code") or []
        h_precips = hourly_raw.get("precipitation_probability") or []

        tz = ZoneInfo(self.settings.timezone)
        now_local = datetime.now(tz).replace(minute=0, second=0, microsecond=0)
        now_key = now_local.strftime("%Y-%m-%dT%H:00")
        base_idx = 0
        for idx, tstr in enumerate(h_times):
            if tstr >= now_key:
                base_idx = idx
                break

        hourly_steps: List[Dict[str, Any]] = []
        for offset in (1, 2, 4, 8, 12):
            idx = base_idx + offset
            if idx < len(h_times):
                c = int(h_codes[idx]) if idx < len(h_codes) else 0
                hm = WMO_CODES.get(c, {"label": "Cloudy", "icon": "cloud"})
                try:
                    dt = datetime.fromisoformat(h_times[idx])
                    hr = dt.strftime("%-I%p").lower().replace("am", "a").replace("pm", "p")
                except Exception:
                    hr = f"+{offset}h"
                hourly_steps.append(
                    {
                        "offset_h": offset,
                        "label": f"+{offset}h",
                        "hour_label": hr,
                        "temp": round(h_temps[idx]) if idx < len(h_temps) else None,
                        "precip_pct": h_precips[idx] if idx < len(h_precips) else 0,
                        "label_cond": hm["label"],
                        "icon": hm["icon"],
                    }
                )

        payload = {
            "location": self.settings.weather_location_name,
            "units": "°F" if unit == "fahrenheit" else "°C",
            "wind_units": "mph" if unit == "fahrenheit" else "km/h",
            "synced_at_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "current": {
                "temp": round(cur.get("temperature_2m", 0)),
                "feels_like": round(cur.get("apparent_temperature", 0)),
                "humidity": cur.get("relative_humidity_2m"),
                "wind": round(cur.get("wind_speed_10m", 0)),
                "label": meta["label"],
                "icon": meta["icon"],
            },
            "hourly_steps": hourly_steps,
            "daily": daily,
        }
        self._latest = payload
        try:
            self.cache_file.write_text(json.dumps(payload), encoding="utf-8")
        except Exception:
            pass
        return payload
