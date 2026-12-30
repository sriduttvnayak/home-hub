"""'Leave by' times for calendar events with a street address: address lookup (TomTom) + drive time from home.

Each event is checked once a day while it is on the calendar board, and once an hour on its own day. Only the street
address is sent out, never the event title or a business name written before the address.
"""
from __future__ import annotations

import asyncio
import json
import logging
import re
import time
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Dict, List, Optional
from urllib.parse import quote
from zoneinfo import ZoneInfo

import httpx

from .commute_service import CommuteService
from .config import Settings
from .event_weather import _miles, _norm
from .safe_errors import safe_error
from .yaml_cache import write_private_json

logger = logging.getLogger("hub.leave_times")

GEOCODE_URL = "https://api.tomtom.com/search/2/geocode/{query}.json"
DAYS_IN_VIEW = 5  # the longest calendar view
DAY_OF_RECHECK_S = 3600
UNKNOWN_PLACE_TTL_S = 7 * 24 * 3600
AT_HOME_MILES = 0.1
MAX_MILES = 150  # farther than this is a trip, not a drive to an event
MAX_MILES_NO_CITY = 30  # a bare "12 Oak St" must be a nearby one
ROUND_DOWN_MIN = 5
_STREET_WORD = re.compile(
    r"\b(st|street|ave|avenue|rd|road|dr|drive|blvd|boulevard|ln|lane|way|ct|court|pl|place|pkwy|parkway|hwy|highway"
    r"|cir|circle|ter|terrace|sq|square|plaza|broadway)\b", re.I,
)


def street_address(location: str) -> str:
    """The part of a location from its house number on, or '' when it holds no street address."""
    if not location or "://" in location or "@" in location:
        return ""
    parts = [p.strip() for p in re.split(r"[,\n;]+", location) if p.strip()]
    for i, part in enumerate(parts):
        if re.match(r"\d+[A-Za-z]?(-\d+)?\s+\w*[A-Za-z]", part) and _STREET_WORD.search(part):
            return ", ".join(parts[i:])[:200]
    return ""


class LeaveTimes:
    def __init__(self, settings: Settings, commute: CommuteService) -> None:
        self.commute = commute
        self.api_key = settings.tomtom_api_key.strip()
        self.tz = ZoneInfo(settings.timezone)
        self.cache_file = Path(settings.cache_dir) / "leave_times_cache.json"
        self._places: Dict[str, Dict[str, Any]] = {}  # address -> {"place": {"lat", "lon"} or None, "tried": epoch}
        self._trips: Dict[str, Dict[str, Any]] = {}  # home, location and start -> {"tried", "min", "live"}
        self._lock = asyncio.Lock()  # a manual refresh during a scheduled one must not check twice
        try:
            saved = json.loads(self.cache_file.read_text(encoding="utf-8"))
            self._places, self._trips = dict(saved["places"]), dict(saved["trips"])
        except (OSError, ValueError, KeyError, TypeError):
            pass

    async def annotate(self, events: List[Dict[str, Any]]) -> None:
        """Add `leave_by` to upcoming events with an address. Never raises: the calendar matters more."""
        try:
            cfg = self.commute._load_config()
            if not cfg:
                return
            async with self._lock:
                await self._annotate(events, cfg)
        except Exception as exc:
            logger.warning("Leave-by times skipped: %s", safe_error(exc))

    async def _annotate(self, events: List[Dict[str, Any]], cfg: Dict[str, Any]) -> None:
        origin, now = cfg["origin"], time.time()
        before = json.dumps([self._places, self._trips])
        addresses = {street_address(e.get("location") or "") for e in events}
        self._places = {k: v for k, v in self._places.items() if k in addresses}

        def trip_key(ev: Dict[str, Any]) -> str:
            return f"{origin['lat']},{origin['lon']}|{ev['location']}|{ev['start_iso']}"

        trips: Dict[str, List[Dict[str, Any]]] = {}
        for ev in events:
            if ev.get("location") and self._is_upcoming(ev, now):
                trips.setdefault(trip_key(ev), []).append(ev)
        self._trips = {k: v for k, v in self._trips.items() if k in trips}

        async with httpx.AsyncClient(timeout=8.0) as client:
            for key, same_trip in trips.items():  # one at a time, so a shared address is looked up once
                start = datetime.fromisoformat(same_trip[0]["start_iso"])
                if self._is_due(key, start, now):
                    await self._check(client, key, same_trip[0]["location"], start, cfg, now)
                trip = self._trips.get(key) or {}
                if trip.get("min"):
                    for ev in same_trip:
                        ev["leave_by"] = {
                            "iso": self._leave_at(start, trip["min"]).isoformat(),
                            "drive_min": trip["min"],
                            "live_traffic": trip["live"],
                        }
        if json.dumps([self._places, self._trips]) != before:
            write_private_json(self.cache_file, {"places": self._places, "trips": self._trips})

    def _is_upcoming(self, ev: Dict[str, Any], now: float) -> bool:
        if ev["all_day"]:
            return False
        start = datetime.fromisoformat(ev["start_iso"]).astimezone(self.tz)
        if start.hour == start.minute == 0:
            return False  # the last day of a longer event, which really began earlier
        last_day = datetime.fromtimestamp(now, self.tz).date() + timedelta(days=DAYS_IN_VIEW - 1)
        return start.timestamp() > now and start.date() <= last_day

    @staticmethod
    def _leave_at(start: datetime, minutes: int) -> datetime:
        leave = start - timedelta(minutes=minutes)
        return leave - timedelta(minutes=leave.minute % ROUND_DOWN_MIN, seconds=leave.second)

    def _is_due(self, key: str, start: datetime, now: float) -> bool:
        """Once a day before the event's day, once an hour on it, and never after it is time to leave."""
        trip = self._trips.get(key)
        if not trip:
            return True
        if trip.get("min") and now >= self._leave_at(start, trip["min"]).timestamp():
            return False
        today = datetime.fromtimestamp(now, self.tz).date()
        if start.astimezone(self.tz).date() == today:
            return now - trip["tried"] >= DAY_OF_RECHECK_S
        return datetime.fromtimestamp(trip["tried"], self.tz).date() != today

    async def _check(self, client: httpx.AsyncClient, key: str, location: str, start: datetime,
                     cfg: Dict[str, Any], now: float) -> None:
        trip = self._trips.setdefault(key, {"min": None, "live": False})
        trip["tried"] = now  # failures wait their turn too, so an outage can't use up the limit
        origin = cfg["origin"]
        place = next((d for d in cfg["destinations"] if _norm(d.get("name")) == _norm(location)), None)
        if place is None:
            place = await self._locate(client, street_address(location), origin, now)
        if place is None:
            trip["min"] = None
            return
        miles = _miles(origin["lat"], origin["lon"], place["lat"], place["lon"])
        if not AT_HOME_MILES <= miles <= MAX_MILES:
            trip["min"] = None
            return
        dest = {"id": "event", "name": "event", "lat": place["lat"], "lon": place["lon"]}
        if self.api_key:
            try:
                route = await self.commute._fetch_tomtom_route(client, origin, dest, self.api_key, arrive_at=start)
                if route:
                    trip.update(min=route["duration_min"], live=True)
                    return
            except Exception as exc:
                logger.warning("Leave-by traffic check failed: %s", safe_error(exc))
        if trip["min"]:
            return  # the last good time beats a free estimate that ignores traffic
        try:
            route = await self.commute._fetch_osrm_route(client, origin, dest)
            if route:
                trip.update(min=route["duration_min"], live=False)
        except Exception as exc:
            logger.warning("Leave-by route failed: %s", safe_error(exc))

    async def _locate(self, client: httpx.AsyncClient, address: str, origin: Dict[str, Any],
                      now: float) -> Optional[Dict[str, Any]]:
        if not address:
            return None
        known = self._places.get(address)
        if known and (known["place"] or now - known["tried"] < UNKNOWN_PLACE_TTL_S):
            return known["place"]
        if not self.api_key:
            return None
        try:
            resp = await client.get(
                GEOCODE_URL.format(query=quote(address, safe="")),
                params={"key": self.api_key, "limit": 1, "lat": origin["lat"], "lon": origin["lon"]},
            )
            resp.raise_for_status()
            place = None
            for hit in (resp.json().get("results") or [])[:1]:
                pos = hit["position"]
                near = _miles(origin["lat"], origin["lon"], pos["lat"], pos["lon"]) <= MAX_MILES_NO_CITY
                if hit.get("type") in ("Point Address", "Address Range", "Street") and (near or "," in address):
                    place = {"lat": pos["lat"], "lon": pos["lon"]}
            self._places[address] = {"place": place, "tried": now}
            return place
        except Exception as exc:
            logger.warning("Event address lookup failed: %s", safe_error(exc))  # not cached, so it is retried
            return None
