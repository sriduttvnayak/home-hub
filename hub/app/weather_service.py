from __future__ import annotations

import json
import logging
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional
from zoneinfo import ZoneInfo

import httpx

from .config import Settings
from .safe_errors import safe_error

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
    56: {"label": "Freezing Drizzle", "icon": "rain"},
    57: {"label": "Freezing Drizzle", "icon": "rain"},
    61: {"label": "Light Rain", "icon": "rain"},
    63: {"label": "Rain", "icon": "rain"},
    65: {"label": "Heavy Rain", "icon": "rain"},
    66: {"label": "Freezing Rain", "icon": "rain"},
    67: {"label": "Freezing Rain", "icon": "rain"},
    71: {"label": "Light Snow", "icon": "snow"},
    73: {"label": "Snow", "icon": "snow"},
    75: {"label": "Heavy Snow", "icon": "snow"},
    77: {"label": "Snow Grains", "icon": "snow"},
    80: {"label": "Showers", "icon": "rain"},
    81: {"label": "Showers", "icon": "rain"},
    82: {"label": "Heavy Showers", "icon": "rain"},
    85: {"label": "Snow Showers", "icon": "snow"},
    86: {"label": "Snow Showers", "icon": "snow"},
    95: {"label": "Thunderstorm", "icon": "storm"},
    96: {"label": "Thunderstorm", "icon": "storm"},
    99: {"label": "Thunderstorm", "icon": "storm"},
}


def _deg_to_cardinal(deg: Optional[float]) -> str:
    if deg is None:
        return ""
    dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"]
    return dirs[int((float(deg) + 22.5) // 45) % 8]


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
            "current": "temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m",
            "hourly": "temperature_2m,weather_code,precipitation_probability,uv_index,wind_speed_10m",
            "daily": "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,uv_index_max,wind_speed_10m_max,wind_gusts_10m_max,sunrise,sunset",
            "temperature_unit": unit,
            "wind_speed_unit": "mph" if unit == "fahrenheit" else "kmh",
            "timezone": self.settings.timezone,
            "forecast_days": 6,
        }
        aqi_params = {
            "latitude": self.settings.weather_lat,
            "longitude": self.settings.weather_lon,
            "current": "us_aqi,pm2_5,pm10,ozone",
            "timezone": self.settings.timezone,
        }
        try:
            async with httpx.AsyncClient(timeout=15.0) as client:
                resp = await client.get("https://api.open-meteo.com/v1/forecast", params=params)
                resp.raise_for_status()
                data = resp.json()
                aqi_data = None
                try:
                    aq_resp = await client.get(
                        "https://air-quality-api.open-meteo.com/v1/air-quality",
                        params=aqi_params,
                    )
                    if aq_resp.status_code == 200:
                        aqi_data = aq_resp.json().get("current")
                except Exception as aq_exc:
                    logger.warning("AQI fetch failed: %s", safe_error(aq_exc))

                # Optional Secondary City (configured via SECONDARY_CITY_* in .env)
                sec_name = self.settings.secondary_city_name.strip()
                sec_data = None
                sec_aqi = None
                if sec_name:
                    sec_unit = (
                        "fahrenheit"
                        if self.settings.secondary_city_units.lower() == "fahrenheit"
                        else "celsius"
                    )
                    try:
                        sec_resp = await client.get(
                            "https://api.open-meteo.com/v1/forecast",
                            params={
                                "latitude": self.settings.secondary_city_lat,
                                "longitude": self.settings.secondary_city_lon,
                                "current": "temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m",
                                "hourly": "temperature_2m,weather_code,precipitation_probability,uv_index,wind_speed_10m",
                                "daily": "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset",
                                "temperature_unit": sec_unit,
                                "wind_speed_unit": "mph" if sec_unit == "fahrenheit" else "kmh",
                                "timezone": self.settings.secondary_city_timezone,
                                "forecast_days": 5,
                            },
                        )
                        if sec_resp.status_code == 200:
                            sec_data = sec_resp.json()
                        sec_aq_resp = await client.get(
                            "https://air-quality-api.open-meteo.com/v1/air-quality",
                            params={
                                "latitude": self.settings.secondary_city_lat,
                                "longitude": self.settings.secondary_city_lon,
                                "current": "us_aqi",
                                "timezone": self.settings.secondary_city_timezone,
                            },
                        )
                        if sec_aq_resp.status_code == 200:
                            sec_aqi = (sec_aq_resp.json().get("current") or {}).get("us_aqi")
                    except Exception as sec_exc:
                        logger.warning("Secondary city weather fetch failed: %s", safe_error(sec_exc))
        except Exception as exc:
            logger.warning("Weather fetch failed: %s", safe_error(exc))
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
        sunrises = daily_raw.get("sunrise") or []
        sunsets = daily_raw.get("sunset") or []

        def _fmt_sun(iso_str: Optional[str]) -> Optional[str]:
            if not iso_str:
                return None
            try:
                dt = datetime.fromisoformat(iso_str)
                return dt.strftime("%-I:%M%p").lower().replace("am", "a").replace("pm", "p")
            except Exception:
                return None

        sun_events: List[Dict[str, Any]] = []
        for idx in range(min(2, len(dates))):
            if idx < len(sunrises) and sunrises[idx]:
                sun_events.append(
                    {"type": "sunrise", "time": sunrises[idx], "label": _fmt_sun(sunrises[idx])}
                )
            if idx < len(sunsets) and sunsets[idx]:
                sun_events.append(
                    {"type": "sunset", "time": sunsets[idx], "label": _fmt_sun(sunsets[idx])}
                )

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
        h_uvs = hourly_raw.get("uv_index") or []
        h_winds = hourly_raw.get("wind_speed_10m") or []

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

        # Next 16 hours of Temp + UV + hourly condition for the Around tab combined bar/line chart
        hourly_uv_temp: List[Dict[str, Any]] = []
        for idx in range(base_idx, min(base_idx + 16, len(h_times))):
            c = int(h_codes[idx]) if idx < len(h_codes) and h_codes[idx] is not None else 0
            hm = WMO_CODES.get(c, {"label": "Cloudy", "icon": "cloud"})
            try:
                dt = datetime.fromisoformat(h_times[idx])
                hr = dt.strftime("%-I%p").lower().replace("am", "a").replace("pm", "p")
            except Exception:
                hr = ""
            hourly_uv_temp.append(
                {
                    "time": h_times[idx],
                    "hour_label": hr,
                    "temp": round(h_temps[idx]) if idx < len(h_temps) and h_temps[idx] is not None else None,
                    "uv": round(float(h_uvs[idx]), 1) if idx < len(h_uvs) and h_uvs[idx] is not None else 0.0,
                    "wind": round(float(h_winds[idx]), 1) if idx < len(h_winds) and h_winds[idx] is not None else None,
                    "precip_pct": h_precips[idx] if idx < len(h_precips) else 0,
                    "weather_code": c,
                    "icon": hm["icon"],
                    "label": hm["label"],
                }
            )

        aqi_out: Optional[Dict[str, Any]] = None
        if isinstance(aqi_data, dict) and aqi_data.get("us_aqi") is not None:
            us_aqi = int(round(float(aqi_data["us_aqi"])))
            if us_aqi <= 50:
                cat = "Good"
            elif us_aqi <= 100:
                cat = "Moderate"
            elif us_aqi <= 150:
                cat = "Sensitive"
            elif us_aqi <= 200:
                cat = "Unhealthy"
            elif us_aqi <= 300:
                cat = "Very Unhealthy"
            else:
                cat = "Hazardous"
            aqi_out = {
                "us_aqi": us_aqi,
                "category": cat,
                "pm2_5": round(float(aqi_data["pm2_5"]), 1) if aqi_data.get("pm2_5") is not None else None,
                "pm10": round(float(aqi_data["pm10"]), 1) if aqi_data.get("pm10") is not None else None,
                "ozone": round(float(aqi_data["ozone"]), 1) if aqi_data.get("ozone") is not None else None,
            }

        secondary_out: Optional[Dict[str, Any]] = None
        if sec_name and isinstance(sec_data, dict) and sec_data.get("current"):
            sc = sec_data["current"]
            scode = int(sc.get("weather_code", 0))
            sm = WMO_CODES.get(scode, {"label": "Cloudy", "icon": "cloud"})
            sd = sec_data.get("daily") or {}
            sdates = sd.get("time") or []
            scodes = sd.get("weather_code") or []
            shighs = sd.get("temperature_2m_max") or []
            slows = sd.get("temperature_2m_min") or []
            sprecips = sd.get("precipitation_probability_max") or []
            ssunrises = sd.get("sunrise") or []
            ssunsets = sd.get("sunset") or []
            sdaily = []
            for i in range(len(sdates)):
                dm = WMO_CODES.get(int(scodes[i]) if i < len(scodes) else 0, {"label": "Cloudy", "icon": "cloud"})
                sdaily.append(
                    {
                        "date": sdates[i],
                        "high": round(shighs[i]) if i < len(shighs) else None,
                        "low": round(slows[i]) if i < len(slows) else None,
                        "precip_pct": sprecips[i] if i < len(sprecips) else 0,
                        "label": dm["label"],
                        "icon": dm["icon"],
                    }
                )

            sec_sun_events: List[Dict[str, Any]] = []
            for idx in range(min(2, len(sdates))):
                if idx < len(ssunrises) and ssunrises[idx]:
                    sec_sun_events.append(
                        {"type": "sunrise", "time": ssunrises[idx], "label": _fmt_sun(ssunrises[idx])}
                    )
                if idx < len(ssunsets) and ssunsets[idx]:
                    sec_sun_events.append(
                        {"type": "sunset", "time": ssunsets[idx], "label": _fmt_sun(ssunsets[idx])}
                    )

            sh = sec_data.get("hourly") or {}
            sh_times = sh.get("time") or []
            sh_temps = sh.get("temperature_2m") or []
            sh_codes = sh.get("weather_code") or []
            sh_precips = sh.get("precipitation_probability") or []
            sh_uvs = sh.get("uv_index") or []
            sh_winds = sh.get("wind_speed_10m") or []
            sec_tz = ZoneInfo(self.settings.secondary_city_timezone)
            sec_now_key = datetime.now(sec_tz).replace(minute=0, second=0, microsecond=0).strftime("%Y-%m-%dT%H:00")
            s_base = 0
            for idx, tstr in enumerate(sh_times):
                if tstr >= sec_now_key:
                    s_base = idx
                    break
            sec_hourly_uv_temp: List[Dict[str, Any]] = []
            for idx in range(s_base, min(s_base + 16, len(sh_times))):
                sc_hr = int(sh_codes[idx]) if idx < len(sh_codes) and sh_codes[idx] is not None else 0
                shm = WMO_CODES.get(sc_hr, {"label": "Cloudy", "icon": "cloud"})
                try:
                    dt = datetime.fromisoformat(sh_times[idx])
                    hr = dt.strftime("%-I%p").lower().replace("am", "a").replace("pm", "p")
                except Exception:
                    hr = ""
                sec_hourly_uv_temp.append(
                    {
                        "time": sh_times[idx],
                        "hour_label": hr,
                        "temp": round(sh_temps[idx]) if idx < len(sh_temps) and sh_temps[idx] is not None else None,
                        "uv": round(float(sh_uvs[idx]), 1) if idx < len(sh_uvs) and sh_uvs[idx] is not None else 0.0,
                        "wind": round(float(sh_winds[idx]), 1) if idx < len(sh_winds) and sh_winds[idx] is not None else None,
                        "precip_pct": sh_precips[idx] if idx < len(sh_precips) else 0,
                        "weather_code": sc_hr,
                        "icon": shm["icon"],
                        "label": shm["label"],
                    }
                )

            sec_unit_sym = "°F" if self.settings.secondary_city_units.lower() == "fahrenheit" else "°C"
            secondary_out = {
                "location": sec_name,
                "timezone": self.settings.secondary_city_timezone,
                "tz_abbr": self.settings.secondary_city_tz_abbr,
                "units": sec_unit_sym,
                "wind_units": "mph" if self.settings.secondary_city_units.lower() == "fahrenheit" else "km/h",
                "us_aqi": int(round(float(sec_aqi))) if sec_aqi is not None else None,
                "today_sunrise": _fmt_sun(ssunrises[0]) if ssunrises else None,
                "today_sunset": _fmt_sun(ssunsets[0]) if ssunsets else None,
                "sun_events": sec_sun_events,
                "hourly_uv_temp": sec_hourly_uv_temp,
                "current": {
                    "temp": round(sc.get("temperature_2m", 0)),
                    "humidity": sc.get("relative_humidity_2m"),
                    "wind": round(sc.get("wind_speed_10m", 0)),
                    "label": sm["label"],
                    "icon": sm["icon"],
                },
                "daily": sdaily,
            }

        # Preserve last known AQI / secondary city if only a secondary upstream call blipped
        if aqi_out is None and self._latest:
            aqi_out = self._latest.get("aqi")
        if secondary_out is None and sec_name and self._latest:
            secondary_out = self._latest.get("secondary_city")

        payload = {
            "location": self.settings.weather_location_name,
            "lat": self.settings.weather_lat,
            "lon": self.settings.weather_lon,
            "units": "°F" if unit == "fahrenheit" else "°C",
            "wind_units": "mph" if unit == "fahrenheit" else "km/h",
            "synced_at_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "current": {
                "temp": round(cur.get("temperature_2m", 0)),
                "feels_like": round(cur.get("apparent_temperature", 0)),
                "humidity": cur.get("relative_humidity_2m"),
                "wind": round(cur.get("wind_speed_10m", 0)),
                "wind_gust": round(cur.get("wind_gusts_10m", 0)) if cur.get("wind_gusts_10m") is not None else None,
                "wind_deg": round(cur.get("wind_direction_10m", 0)) if cur.get("wind_direction_10m") is not None else None,
                "wind_dir": _deg_to_cardinal(cur.get("wind_direction_10m")),
                "label": meta["label"],
                "icon": meta["icon"],
            },
            "aqi": aqi_out,
            "secondary_city": secondary_out,
            "sun_events": sun_events,
            "today_sunrise": _fmt_sun(sunrises[0]) if sunrises else None,
            "today_sunset": _fmt_sun(sunsets[0]) if sunsets else None,
            "hourly_steps": hourly_steps,
            "hourly_uv_temp": hourly_uv_temp,
            "daily": daily,
        }
        self._latest = payload
        try:
            self.cache_file.write_text(json.dumps(payload), encoding="utf-8")
        except Exception:
            pass
        return payload
