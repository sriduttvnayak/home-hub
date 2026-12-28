"""Destination forecasts for calendar events that happen away from home (Open-Meteo, no API key).

Only the city part of an event's location is ever sent out, never the street address or the event title.
"""
from __future__ import annotations

import asyncio
import json
import logging
import math
import re
import time
import unicodedata
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import httpx

from .config import Settings
from .safe_errors import safe_error
from .weather_service import WMO_CODES

logger = logging.getLogger("hub.event_weather")

GEOCODE_URL = "https://geocoding-api.open-meteo.com/v1/search"
FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
AWAY_MILES = 3  # closer than this, the day's own forecast already covers it
FORECAST_TTL_S = 3 * 3600
FAILED_RETRY_S = 30 * 60
UNKNOWN_PLACE_TTL_S = 7 * 24 * 3600
CACHE_VERSION = 2
SHOW_RAIN_ABOVE_PCT = 20
SHOW_UV_ABOVE = 3
MIN_POPULATION_UNHINTED = 100_000  # a bare word must be a real city, not a room or business name

US_STATES = dict(
    pair.split(":") for pair in (
        "AL:Alabama,AK:Alaska,AZ:Arizona,AR:Arkansas,CA:California,CO:Colorado,CT:Connecticut,DE:Delaware,"
        "DC:District of Columbia,FL:Florida,GA:Georgia,HI:Hawaii,ID:Idaho,IL:Illinois,IN:Indiana,IA:Iowa,"
        "KS:Kansas,KY:Kentucky,LA:Louisiana,ME:Maine,MD:Maryland,MA:Massachusetts,MI:Michigan,MN:Minnesota,"
        "MS:Mississippi,MO:Missouri,MT:Montana,NE:Nebraska,NV:Nevada,NH:New Hampshire,NJ:New Jersey,"
        "NM:New Mexico,NY:New York,NC:North Carolina,ND:North Dakota,OH:Ohio,OK:Oklahoma,OR:Oregon,"
        "PA:Pennsylvania,RI:Rhode Island,SC:South Carolina,SD:South Dakota,TN:Tennessee,TX:Texas,UT:Utah,"
        "VT:Vermont,VA:Virginia,WA:Washington,WV:West Virginia,WI:Wisconsin,WY:Wyoming"
    ).split(",")
)
COUNTRY_ALIASES = {"usa": "us", "united states": "us", "united states of america": "us", "uk": "gb", "england": "gb"}
_STREET = re.compile(
    r"\b(st|street|ave|avenue|rd|road|dr|drive|blvd|boulevard|ln|lane|way|ct|court|pl|place|pkwy|parkway|hwy"
    r"|highway|suite|ste|unit|apt|floor|room|bldg|building)\.?$",
    re.I,
)


def _norm(text: Any) -> str:
    plain = unicodedata.normalize("NFKD", str(text or "")).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", " ", plain.lower()).strip()


def place_candidates(location: str) -> List[Tuple[str, str]]:
    """Return up to two (city, region) guesses from a location, most reliable first; region may be ''."""
    if not location or "://" in location or "@" in location:
        return []  # video-call links and email addresses
    parts = []
    for raw in re.split(r"[,\n;]+", location):
        words = [w for w in raw.split() if not re.search(r"\d|#", w)]  # drop house numbers and postcodes
        if words:
            parts.append(" ".join(words))
    out: List[Tuple[str, str]] = []
    region = ""
    for i in range(len(parts) - 1, -1, -1):
        part = parts[i]
        is_region = part.upper() in US_STATES or _norm(part) in COUNTRY_ALIASES
        if is_region and (i > 0 or len(parts) > 1):
            region = part if part.upper() in US_STATES or not region else region
            continue
        if _STREET.search(part) or len(part.split()) > 4 or len(part) < 3:
            continue
        out.append((part, region or (parts[i + 1] if i + 1 < len(parts) else "")))
        if len(out) == 2:
            break
    # "Paris, France": the part followed by a region is a better guess than the last part on its own
    return sorted(out, key=lambda c: not c[1])


def _in_region(result: Dict[str, Any], region: str) -> bool:
    wanted = _norm(region)
    if region.upper() in US_STATES and result.get("country_code") == "US":
        return _norm(result.get("admin1")) == _norm(US_STATES[region.upper()])
    wanted = COUNTRY_ALIASES.get(wanted, wanted)
    return wanted in {_norm(result.get(k)) for k in ("admin1", "admin2", "country", "country_code")}


def _miles(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    a, b = math.radians(lat1), math.radians(lat2)
    h = math.sin((b - a) / 2) ** 2 + math.cos(a) * math.cos(b) * math.sin(math.radians(lon2 - lon1) / 2) ** 2
    return 3958.8 * 2 * math.asin(math.sqrt(h))


def summarize(event: Dict[str, Any], forecast: Dict[str, Any], fahrenheit: bool) -> Optional[Dict[str, Any]]:
    """Weather for the event's own hours; rain and UV also look an hour before and after."""
    if event["all_day"]:
        # Midnight to midnight at the destination
        day = datetime.fromisoformat(event["date"]).replace(tzinfo=timezone.utc)
        start = day.timestamp() - forecast.get("offset", 0)
        end, margin = start + 23 * 3600, 0
    else:
        start = datetime.fromisoformat(event["start_iso"]).timestamp()
        end, margin = datetime.fromisoformat(event["end_iso"]).timestamp(), 3600
    rows = forecast.get("hours") or []
    during = [r for r in rows if start - 3600 < r[0] <= end and r[1] is not None]
    nearby = [r for r in rows if start - margin <= r[0] <= end + margin]
    if not during or during[-1][0] < end - 3600:
        return None  # the forecast doesn't reach the end of the event yet

    low, high = round(min(r[1] for r in during)), round(max(r[1] for r in during))
    spread = 5 if fahrenheit else 5 / 1.8
    temps = [low, high] if high - low > spread else [round(sum(r[1] for r in during) / len(during))]
    code = Counter(r[2] for r in during).most_common(1)[0][0]
    wmo = WMO_CODES.get(code, {"label": "", "icon": "cloud"})
    is_night = not any(r[5] for r in during)
    rain = max((r[3] or 0 for r in nearby), default=0)
    uv = round(max((r[4] or 0 for r in nearby), default=0))
    return {
        "temps": temps,
        "label": wmo["label"],
        "icon": "moon" if is_night and wmo["icon"] in ("sun", "sun-cloud") else wmo["icon"],
        "rain_pct": rain if rain > SHOW_RAIN_ABOVE_PCT else None,
        "uv": uv if uv > SHOW_UV_ABOVE else None,
    }


class EventWeather:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.cache_file = Path(settings.cache_dir) / "event_weather_cache.json"
        self._places: Dict[str, Dict[str, Any]] = {}  # location text -> {"place": {...} or None, "at": epoch}
        self._forecasts: Dict[str, Dict[str, Any]] = {}  # "lat,lon" -> {"hours", "offset", "at", "tried"}
        try:
            saved = json.loads(self.cache_file.read_text(encoding="utf-8"))
            if saved.get("version") == CACHE_VERSION:
                self._places, self._forecasts = saved["places"], saved["forecasts"]
        except (OSError, ValueError, KeyError, TypeError):
            pass

    async def annotate(self, events: List[Dict[str, Any]]) -> None:
        """Add `weather` to each event held away from home. Never raises: the calendar matters more."""
        try:
            before = json.dumps([self._places, self._forecasts])
            locations = {e["location"] for e in events if e.get("location")}
            self._places = {k: v for k, v in self._places.items() if k in locations}
            async with httpx.AsyncClient(timeout=8.0) as client:
                await asyncio.gather(*(self._locate(client, loc) for loc in locations))
                keys = {}
                for loc in locations:
                    place = (self._places.get(loc) or {}).get("place")
                    if place and self._is_away(place):
                        keys[loc] = f"{place['lat']:.2f},{place['lon']:.2f}"
                self._forecasts = {k: v for k, v in self._forecasts.items() if k in keys.values()}
                await asyncio.gather(*(self._load_forecast(client, key) for key in set(keys.values())))
            for ev in events:
                key = keys.get(ev.get("location") or "")
                weather = summarize(ev, self._forecasts[key], self._fahrenheit) if key else None
                if weather:
                    ev["weather"] = weather
            if json.dumps([self._places, self._forecasts]) != before:
                self.cache_file.write_text(
                    json.dumps({"version": CACHE_VERSION, "places": self._places, "forecasts": self._forecasts}),
                    encoding="utf-8",
                )
        except Exception as exc:
            logger.warning("Event weather skipped: %s", safe_error(exc))

    @property
    def _fahrenheit(self) -> bool:
        return self.settings.weather_units.lower() == "fahrenheit"

    def _is_away(self, place: Dict[str, Any]) -> bool:
        s = self.settings
        return _miles(s.weather_lat, s.weather_lon, place["lat"], place["lon"]) >= AWAY_MILES

    async def _locate(self, client: httpx.AsyncClient, location: str) -> None:
        known = self._places.get(location)
        if known and (known["place"] or time.time() - known["at"] < UNKNOWN_PLACE_TTL_S):
            return
        try:
            place = None
            for name, region in place_candidates(location):
                resp = await client.get(GEOCODE_URL, params={"name": name, "count": 50, "language": "en"})
                resp.raise_for_status()
                towns = [r for r in resp.json().get("results") or [] if str(r.get("feature_code")).startswith("PPL")]
                if region:
                    towns = [r for r in towns if _in_region(r, region)]
                else:
                    towns = [
                        r for r in towns
                        if _norm(r["name"]) == _norm(name) and (r.get("population") or 0) >= MIN_POPULATION_UNHINTED
                    ]
                if towns:
                    # Prefer the exact name over look-alikes, then the bigger town
                    best = max(towns, key=lambda r: (_norm(r["name"]) == _norm(name), r.get("population") or 0))
                    place = {"name": best["name"], "lat": best["latitude"], "lon": best["longitude"]}
                    break
            self._places[location] = {"place": place, "at": time.time()}
        except Exception as exc:
            logger.warning("Event place lookup failed: %s", safe_error(exc))  # not cached, so it is retried

    async def _load_forecast(self, client: httpx.AsyncClient, key: str) -> None:
        now = time.time()
        known = self._forecasts.setdefault(key, {"hours": [], "offset": 0, "at": 0.0, "tried": 0.0})
        if now - known["at"] < FORECAST_TTL_S or now - known["tried"] < FAILED_RETRY_S:
            return
        known["tried"] = now
        lat, lon = key.split(",")
        try:
            resp = await client.get(FORECAST_URL, params={
                "latitude": lat, "longitude": lon, "timezone": "auto", "forecast_days": 16,
                "timeformat": "unixtime",  # absolute times, so events in other time zones line up
                "hourly": "temperature_2m,weather_code,precipitation_probability,uv_index,is_day",
                "temperature_unit": "fahrenheit" if self._fahrenheit else "celsius",
            })
            resp.raise_for_status()
            data = resp.json()
            h = data["hourly"]
            known.update(at=now, offset=data.get("utc_offset_seconds") or 0, hours=[
                list(row) for row in zip(
                    h["time"], h["temperature_2m"], h["weather_code"], h["precipitation_probability"],
                    h["uv_index"], h["is_day"],
                )
            ])
        except Exception as exc:
            logger.warning("Event forecast failed: %s", safe_error(exc))
