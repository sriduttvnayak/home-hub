from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import re
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from zoneinfo import ZoneInfo

import httpx
import recurring_ical_events
from icalendar import Calendar

from .commute_service import CommuteService
from .config import CalendarSource, Settings
from .event_weather import EventWeather
from .leave_times import LeaveTimes
from .safe_errors import redact_urls, safe_error

logger = logging.getLogger("hub.calendar")


def _normalize_title(title: str) -> str:
    return re.sub(r"\s+", " ", (title or "").strip().lower())


def _to_local_dt(val: Any, tz: ZoneInfo) -> Tuple[datetime, bool]:
    """Return (local_datetime, is_all_day)."""
    if isinstance(val, datetime):
        if val.tzinfo is None:
            return val.replace(tzinfo=tz), False
        return val.astimezone(tz), False
    if isinstance(val, date):
        return datetime.combine(val, time.min, tzinfo=tz), True
    raise ValueError(f"Unsupported date value: {val!r}")


def _parse_ics_bytes(
    ics_bytes: bytes,
    source: CalendarSource,
    window_start: datetime,
    window_end: datetime,
    tz: ZoneInfo,
) -> List[Dict[str, Any]]:
    cal = Calendar.from_ical(ics_bytes)
    expanded = recurring_ical_events.of(cal).between(window_start, window_end)
    events: List[Dict[str, Any]] = []

    for comp in expanded:
        summary = str(comp.get("SUMMARY", "Untitled")).strip()
        dtstart_prop = comp.get("DTSTART")
        if not dtstart_prop:
            continue
        start_dt, all_day = _to_local_dt(dtstart_prop.dt, tz)

        dtend_prop = comp.get("DTEND")
        if dtend_prop:
            end_dt, _ = _to_local_dt(dtend_prop.dt, tz)
        elif all_day:
            end_dt = start_dt + timedelta(days=1)
        else:
            end_dt = start_dt + timedelta(hours=1)

        def emit(day: date, start: datetime, end: datetime, is_all_day: bool) -> None:
            events.append(
                {
                    "title": summary,
                    "date": day.isoformat(),
                    "start_iso": start.isoformat(),
                    "end_iso": end.isoformat(),
                    "all_day": is_all_day,
                    "location": str(comp.get("LOCATION", "") or "").strip(),
                    "source_id": source.id,
                    "source_name": source.name,
                    "owner": source.owner,
                    "color": source.color,
                }
            )

        # Events under 24h (even past midnight) stay one card on their start day
        if not all_day and end_dt - start_dt < timedelta(hours=24):
            emit(start_dt.date(), start_dt, end_dt, False)
            continue

        # Longer events get one entry per covered day in the window. The end is exclusive: an event
        # finishing at midnight doesn't touch that day.
        first_day = start_dt.date()
        last_day = max(first_day, (end_dt - timedelta(microseconds=1)).date())
        day = max(first_day, window_start.date())
        while day <= min(last_day, window_end.date()):
            midnight = datetime.combine(day, time.min, tzinfo=tz)
            next_midnight = datetime.combine(day + timedelta(days=1), time.min, tzinfo=tz)
            starts_today = not all_day and start_dt > midnight
            ends_today = not all_day and end_dt < next_midnight
            if starts_today or ends_today:
                emit(day, max(start_dt, midnight), min(end_dt, next_midnight), False)
            else:
                emit(day, midnight, datetime.combine(day, time.max, tzinfo=tz), True)
            day += timedelta(days=1)
    return events


def _fetch_caldav_events(
    source: CalendarSource,
    window_start: datetime,
    window_end: datetime,
    tz: ZoneInfo,
) -> List[Dict[str, Any]]:
    """Fetch events via CalDAV (e.g., private Apple iCloud with app-specific password)."""
    import caldav  # lazy import

    client = caldav.DAVClient(
        url=source.url or "https://caldav.icloud.com",
        username=source.username,
        password=source.password,
    )
    principal = client.principal()
    calendars = principal.calendars()
    events: List[Dict[str, Any]] = []
    searched = 0
    last_error: Optional[Exception] = None

    for c in calendars:
        if source.calendar_name and (c.name or "").lower() != source.calendar_name.lower():
            continue
        try:
            results = c.date_search(start=window_start, end=window_end, expand=True)
            searched += 1
        except Exception as exc:
            last_error = exc
            continue
        for ev in results:
            try:
                raw = ev.data.encode("utf-8") if isinstance(ev.data, str) else ev.data
                events.extend(_parse_ics_bytes(raw, source, window_start, window_end, tz))
            except Exception:
                continue
    # Some accounts hold unsearchable lists (e.g. Reminders); only fail if nothing could be read
    if last_error is not None and searched == 0:
        raise last_error
    return events


def _source_key(src: CalendarSource) -> str:
    """Identify a feed by its address, so editing it never revives the old feed's events."""
    raw = "|".join((src.type, src.url, src.username or "", src.calendar_name or ""))
    return f"{src.id}-{hashlib.sha256(raw.encode('utf-8')).hexdigest()[:16]}"


def _deduplicate_events(raw_events: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Merge shared family events appearing across multiple calendars (PRD-01)."""
    merged: Dict[Tuple[str, str, bool, str], Dict[str, Any]] = {}

    for ev in raw_events:
        # Bucket start time to the minute for dedup key
        start_key = ev["date"] if ev["all_day"] else ev["start_iso"][:16]
        key = (_normalize_title(ev["title"]), start_key, ev["all_day"], ev["date"])

        if key not in merged:
            merged[key] = {
                "id": f"{ev['date']}-{abs(hash(key)) % 10_000_000}",
                "title": ev["title"],
                "date": ev["date"],
                "start_iso": ev["start_iso"],
                "end_iso": ev["end_iso"],
                "all_day": ev["all_day"],
                "location": ev["location"],
                "owners": [{"name": ev["owner"], "color": ev["color"]}],
                "shared": False,
            }
        else:
            existing = merged[key]
            owner_names = {o["name"] for o in existing["owners"]}
            if ev["owner"] not in owner_names:
                existing["owners"].append({"name": ev["owner"], "color": ev["color"]})
                existing["shared"] = len(existing["owners"]) > 1
            if not existing["location"] and ev["location"]:
                existing["location"] = ev["location"]

    result = list(merged.values())
    result.sort(key=lambda e: (e["date"], not e["all_day"], e["start_iso"], e["title"].lower()))
    return result


def _demo_calendar_payload(tz: ZoneInfo) -> Dict[str, Any]:
    """Shown on first boot before config/calendars.yaml is populated."""
    today = datetime.now(tz).date()
    people = [
        {"name": "Member A", "color": "#38bdf8"},
        {"name": "Member B", "color": "#c084fc"},
        {"name": "Family", "color": "#34d399"},
    ]

    def mk(day_offset: int, start_h: int, start_m: int, dur_m: int, title: str, owners: List[Dict[str, str]], location: str = "", all_day: bool = False):
        d = today + timedelta(days=day_offset)
        s = datetime.combine(d, time(start_h, start_m), tzinfo=tz)
        e = s + timedelta(minutes=dur_m)
        return {
            "id": f"demo-{day_offset}-{start_h}-{abs(hash(title)) % 9999}",
            "title": title,
            "date": d.isoformat(),
            "start_iso": s.isoformat(),
            "end_iso": e.isoformat(),
            "all_day": all_day,
            "location": location,
            "owners": owners,
            "shared": len(owners) > 1,
        }

    events = [
        mk(0, 7, 40, 30, "School Drop-off", [people[0]], "Demo — edit config/calendars.yaml"),
        mk(0, 12, 30, 30, "Midday Sync & Check-in", [people[0], people[1]]),
        mk(0, 17, 30, 60, "Family Dinner & Backyard Walk", [people[2]]),
        mk(1, 9, 0, 45, "Pediatric / Family Appointment", [people[1], people[0]]),
        mk(1, 18, 0, 45, "Pond Filter Quick Check", [people[0]], "Backyard"),
        mk(2, 10, 0, 60, "Swim Class", [people[2]]),
        mk(3, 8, 30, 60, "Weekly Household Planning", [people[0], people[1]]),
        mk(4, 16, 0, 90, "Park & Outing", [people[2]]),
    ]

    return {
        "demo_mode": True,
        "synced_at_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "people": people,
        "events": events,
        "errors": [],
        "source_count": 0,
    }


class CalendarService:
    """Fetches, merges, deduplicates, and caches Google + Apple iCloud calendars."""

    def __init__(self, settings: Settings, commute: Optional[CommuteService] = None) -> None:
        self.settings = settings
        self.tz = ZoneInfo(settings.timezone)
        self.event_weather = EventWeather(settings)
        self.leave_times = LeaveTimes(settings, commute) if commute else None
        self.cache_file = Path(settings.cache_dir) / "calendar_cache.json"
        self.cache_file.parent.mkdir(parents=True, exist_ok=True)
        # Last good events per feed, so one failing feed doesn't blank that person's calendar
        self._source_events: Dict[str, List[Dict[str, Any]]] = {}
        self._latest: Optional[Dict[str, Any]] = self._load_cache()

    def _load_cache(self) -> Optional[Dict[str, Any]]:
        if self.cache_file.exists():
            try:
                raw = json.loads(self.cache_file.read_text(encoding="utf-8"))
                if not isinstance(raw, dict):
                    return None
                source_events = raw.pop("source_events", None)
                if isinstance(source_events, dict):
                    self._source_events = source_events
                # Caches written by older versions may contain private feed URLs
                raw["errors"] = [redact_urls(str(e)) for e in raw.get("errors") or []]
                return raw
            except Exception:
                return None
        return None

    def _save_cache(self, payload: Dict[str, Any]) -> None:
        try:
            self.cache_file.write_text(
                json.dumps({**payload, "source_events": self._source_events}), encoding="utf-8"
            )
        except Exception as exc:
            logger.warning("Could not write calendar cache: %s", exc)

    def get_cached(self) -> Dict[str, Any]:
        if self._latest:
            return self._latest
        return _demo_calendar_payload(self.tz)

    async def refresh(self) -> Dict[str, Any]:
        sources = self.settings.load_calendar_sources()
        if not sources:
            payload = _demo_calendar_payload(self.tz)
            self._latest = payload
            return payload

        now_local = datetime.now(self.tz)
        window_start = datetime.combine(now_local.date() - timedelta(days=1), time.min, tzinfo=self.tz)
        window_end = datetime.combine(now_local.date() + timedelta(days=14), time.max, tzinfo=self.tz)

        raw_events: List[Dict[str, Any]] = []
        errors: List[str] = []
        people_map: Dict[str, str] = {}
        source_events: Dict[str, List[Dict[str, Any]]] = {}
        used_cached_feed = False
        first_day = window_start.date().isoformat()

        async with httpx.AsyncClient(timeout=20.0, follow_redirects=True) as client:
            for src in sources:
                key = _source_key(src)
                people_map.setdefault(src.owner, src.color)
                try:
                    if src.type.lower() == "caldav":
                        evs = await asyncio.to_thread(
                            _fetch_caldav_events, src, window_start, window_end, self.tz
                        )
                    else:
                        url = src.url.strip()
                        if url.startswith("webcal://"):
                            url = "https://" + url[len("webcal://") :]
                        resp = await client.get(url)
                        resp.raise_for_status()
                        evs = await asyncio.to_thread(
                            _parse_ics_bytes, resp.content, src, window_start, window_end, self.tz
                        )
                    source_events[key] = evs
                    raw_events.extend(evs)
                except Exception as exc:
                    msg = f"{src.name}: {safe_error(exc)}"
                    logger.warning("Calendar fetch failed for %s", msg)
                    errors.append(msg)
                    if key in self._source_events:
                        used_cached_feed = True
                        source_events[key] = [
                            {**ev, "owner": src.owner, "color": src.color, "source_name": src.name}
                            for ev in self._source_events[key]
                            if ev["date"] >= first_day
                        ]
                        raw_events.extend(source_events[key])

        # If all feeds failed and we have a non-demo cache, keep cached events with warning
        if len(errors) == len(sources) and self._latest and not self._latest.get("demo_mode"):
            cached = dict(self._latest)
            cached["errors"] = errors
            cached["stale_cache"] = True
            self._latest = cached
            return cached

        self._source_events = source_events
        deduped = _deduplicate_events(raw_events)
        await self.event_weather.annotate(deduped)
        if self.leave_times:
            await self.leave_times.annotate(deduped)
        payload = {
            "demo_mode": False,
            "stale_cache": used_cached_feed,
            "synced_at_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "people": [{"name": k, "color": v} for k, v in people_map.items()],
            "events": deduped,
            "errors": errors,
            "source_count": len(sources),
        }
        self._latest = payload
        self._save_cache(payload)
        return payload
