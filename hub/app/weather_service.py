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


FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
AIR_QUALITY_URL = "https://air-quality-api.open-meteo.com/v1/air-quality"
HOURLY_FIELDS = "temperature_2m,weather_code,precipitation_probability,uv_index,wind_speed_10m,wind_gusts_10m"
AQI_CATEGORIES = ((50, "Good"), (100, "Moderate"), (150, "Sensitive"), (200, "Unhealthy"), (300, "Very Unhealthy"))


def _condition(code: Any) -> Dict[str, str]:
    return WMO_CODES.get(int(code or 0), {"label": "Cloudy", "icon": "cloud"})


def _rounded(value: Any, digits: Optional[int] = None) -> Any:
    return None if value is None else round(float(value), digits)


def _short_time(iso_str: Optional[str], fmt: str) -> Optional[str]:
    """'2026-07-10T06:05' -> '6:05a'"""
    try:
        return datetime.fromisoformat(iso_str or "").strftime(fmt).lower().replace("am", "a").replace("pm", "p")
    except ValueError:
        return None


def _is_fahrenheit(units: str) -> bool:
    return units.lower() == "fahrenheit"


def _forecast_params(lat: float, lon: float, tz: str, units: str) -> Dict[str, Any]:
    f = _is_fahrenheit(units)
    return {
        "latitude": lat,
        "longitude": lon,
        "hourly": HOURLY_FIELDS,
        "temperature_unit": "fahrenheit" if f else "celsius",
        "wind_speed_unit": "mph" if f else "kmh",
        "timezone": tz,
    }


def _parse_city(data: Dict[str, Any], tz: str) -> Dict[str, Any]:
    """Shape an Open-Meteo response the same way for the home and secondary city."""

    def rows(block: str) -> List[Dict[str, Any]]:
        raw = data.get(block) or {}
        return [
            {k: v[i] if v and i < len(v) else None for k, v in raw.items()}
            for i in range(len(raw.get("time") or []))
        ]

    def precip(block: str, field: str, i: int) -> Any:
        values = (data.get(block) or {}).get(field) or []
        return values[i] if i < len(values) else 0  # a missing column means 0; a null means unknown

    days = rows("daily")
    daily = []
    for i, d in enumerate(days):
        daily.append(
            {
                "date": d["time"],
                "high": _rounded(d.get("temperature_2m_max")),
                "low": _rounded(d.get("temperature_2m_min")),
                "precip_pct": precip("daily", "precipitation_probability_max", i),
                "uv_max": _rounded(d.get("uv_index_max"), 1),
                "wind_max": _rounded(d.get("wind_speed_10m_max")),
                "gust_max": _rounded(d.get("wind_gusts_10m_max")),
                **_condition(d.get("weather_code")),
            }
        )

    sun_events = [
        {"type": kind, "time": d[kind], "label": _short_time(d[kind], "%-I:%M%p")}
        for d in days[:2]
        for kind in ("sunrise", "sunset")
        if d.get(kind)
    ]

    # Next 16 hours from the current local hour, for the Around tab chart
    hours = rows("hourly")
    now_key = datetime.now(ZoneInfo(tz)).strftime("%Y-%m-%dT%H:00")
    base = next((i for i, h in enumerate(hours) if h["time"] >= now_key), 0)
    hourly = []
    for i, h in enumerate(hours[base : base + 16], start=base):
        hourly.append(
            {
                "time": h["time"],
                "hour_label": _short_time(h["time"], "%-I%p") or "",
                "temp": _rounded(h.get("temperature_2m")),
                "uv": _rounded(h.get("uv_index") or 0.0, 1),
                "wind": _rounded(h.get("wind_speed_10m"), 1),
                "precip_pct": precip("hourly", "precipitation_probability", i),
                "weather_code": int(h.get("weather_code") or 0),
                **_condition(h.get("weather_code")),
            }
        )

    # Next 48 hours of gusts from the current local hour (past hours excluded so old gusts never linger)
    hourly_gusts_48h = [
        {"time": h["time"], "gust": _rounded(h.get("wind_gusts_10m"), 1)}
        for h in hours
        if h.get("time") and h["time"] >= now_key
    ][:48]

    return {
        "daily": daily,
        "sun_events": sun_events,
        "today_sunrise": _short_time(days[0].get("sunrise"), "%-I:%M%p") if days else None,
        "today_sunset": _short_time(days[0].get("sunset"), "%-I:%M%p") if days else None,
        "hourly_uv_temp": hourly,
        "hourly_gusts_48h": hourly_gusts_48h,
    }


def _parse_aqi(raw: Any) -> Optional[Dict[str, Any]]:
    if not isinstance(raw, dict) or raw.get("us_aqi") is None:
        return None
    us_aqi = int(round(float(raw["us_aqi"])))
    return {
        "us_aqi": us_aqi,
        "category": next((name for limit, name in AQI_CATEGORIES if us_aqi <= limit), "Hazardous"),
        **{k: _rounded(raw.get(k), 1) for k in ("pm2_5", "pm10", "ozone")},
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

    async def _fetch_secondary(self, client: httpx.AsyncClient) -> Optional[Dict[str, Any]]:
        """Optional second city, configured via SECONDARY_CITY_* in .env."""
        cfg = self.settings
        name, tz, units = cfg.secondary_city_name.strip(), cfg.secondary_city_timezone, cfg.secondary_city_units
        if not name:
            return None
        lat, lon = cfg.secondary_city_lat, cfg.secondary_city_lon
        data: Dict[str, Any] = {}
        us_aqi = None
        try:
            resp = await client.get(FORECAST_URL, params={
                **_forecast_params(lat, lon, tz, units),
                "current": "temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m",
                "daily": "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset",
                "forecast_days": 5,
            })
            if resp.status_code == 200:
                data = resp.json()
            aq_resp = await client.get(
                AIR_QUALITY_URL, params={"latitude": lat, "longitude": lon, "current": "us_aqi", "timezone": tz}
            )
            if aq_resp.status_code == 200:
                us_aqi = (aq_resp.json().get("current") or {}).get("us_aqi")
        except Exception as exc:
            logger.warning("Secondary city weather fetch failed: %s", safe_error(exc))

        cur = data.get("current") if isinstance(data, dict) else None
        if not cur:
            return None
        city = _parse_city(data, tz)
        city.pop("hourly_gusts_48h", None)
        for day in city["daily"]:
            for unused in ("uv_max", "wind_max", "gust_max"):  # not requested for this city
                del day[unused]
        return {
            "location": name,
            "timezone": tz,
            "tz_abbr": cfg.secondary_city_tz_abbr,
            "units": "°F" if _is_fahrenheit(units) else "°C",
            "wind_units": "mph" if _is_fahrenheit(units) else "km/h",
            "us_aqi": None if us_aqi is None else int(round(float(us_aqi))),
            "current": {
                "temp": round(cur.get("temperature_2m", 0)),
                "humidity": cur.get("relative_humidity_2m"),
                "wind": round(cur.get("wind_speed_10m", 0)),
                **_condition(cur.get("weather_code")),
            },
            **city,
        }

    async def refresh(self) -> Dict[str, Any]:
        cfg = self.settings
        lat, lon, tz = cfg.weather_lat, cfg.weather_lon, cfg.timezone
        try:
            async with httpx.AsyncClient(timeout=15.0) as client:
                resp = await client.get(FORECAST_URL, params={
                    **_forecast_params(lat, lon, tz, cfg.weather_units),
                    "current": "temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m",
                    "daily": "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,uv_index_max,wind_speed_10m_max,wind_gusts_10m_max,sunrise,sunset",
                    "forecast_days": 6,
                })
                resp.raise_for_status()
                data = resp.json()
                aqi = None
                try:
                    aq_resp = await client.get(AIR_QUALITY_URL, params={
                        "latitude": lat, "longitude": lon, "current": "us_aqi,pm2_5,pm10,ozone", "timezone": tz,
                    })
                    if aq_resp.status_code == 200:
                        aqi = _parse_aqi(aq_resp.json().get("current"))
                except Exception as exc:
                    logger.warning("AQI fetch failed: %s", safe_error(exc))
                secondary = await self._fetch_secondary(client)
        except Exception as exc:
            logger.warning("Weather fetch failed: %s", safe_error(exc))
            return self.get_cached()

        # Preserve last known AQI / secondary city if only a secondary upstream call blipped
        if self._latest:
            aqi = aqi or self._latest.get("aqi")
            if secondary is None and cfg.secondary_city_name.strip():
                secondary = self._latest.get("secondary_city")

        cur = data.get("current") or {}
        city = _parse_city(data, tz)
        hourly = city["hourly_uv_temp"]
        payload = {
            "location": cfg.weather_location_name,
            "timezone": tz,
            "lat": lat,
            "lon": lon,
            "units": "°F" if _is_fahrenheit(cfg.weather_units) else "°C",
            "wind_units": "mph" if _is_fahrenheit(cfg.weather_units) else "km/h",
            "synced_at_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "current": {
                "temp": round(cur.get("temperature_2m", 0)),
                "feels_like": round(cur.get("apparent_temperature", 0)),
                "humidity": cur.get("relative_humidity_2m"),
                "wind": round(cur.get("wind_speed_10m", 0)),
                "wind_gust": _rounded(cur.get("wind_gusts_10m")),
                "wind_deg": _rounded(cur.get("wind_direction_10m")),
                "wind_dir": _deg_to_cardinal(cur.get("wind_direction_10m")),
                **_condition(cur.get("weather_code")),
            },
            "aqi": aqi,
            "secondary_city": secondary,
            # Topbar strip: the forecast 1, 2, 4, 8 and 12 hours from now
            "hourly_steps": [
                {
                    "offset_h": offset,
                    "label": f"+{offset}h",
                    "hour_label": hourly[offset]["hour_label"] or f"+{offset}h",
                    "temp": hourly[offset]["temp"],
                    "precip_pct": hourly[offset]["precip_pct"],
                    "label_cond": hourly[offset]["label"],
                    "icon": hourly[offset]["icon"],
                }
                for offset in (1, 2, 4, 8, 12)
                if offset < len(hourly)
            ],
            **city,
        }
        self._latest = payload
        try:
            self.cache_file.write_text(json.dumps(payload), encoding="utf-8")
        except Exception:
            pass
        return payload
