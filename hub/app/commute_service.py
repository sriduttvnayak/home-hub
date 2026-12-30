from __future__ import annotations

import asyncio
import json
import logging
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple
from zoneinfo import ZoneInfo

import httpx

from .config import Settings
from .safe_errors import safe_error
from .yaml_cache import load_yaml_cached

logger = logging.getLogger("hub.commute")

OSRM_URL = "https://router.project-osrm.org/route/v1/driving/{olon},{olat};{dlon},{dlat}"
TOMTOM_URL = "https://api.tomtom.com/routing/1/calculateRoute/{olat},{olon}:{dlat},{dlon}/json"
GOOGLE_DM_URL = "https://maps.googleapis.com/maps/api/distancematrix/json"


_DAY_NAMES = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")


def _nth_weekday(year: int, month: int, weekday: int, n: int) -> date:
    """Return the nth occurrence (1-indexed) of weekday (0=Mon..6=Sun) in month."""
    first = date(year, month, 1)
    offset = (weekday - first.weekday()) % 7
    return first + timedelta(days=offset + (n - 1) * 7)


def _last_weekday(year: int, month: int, weekday: int) -> date:
    """Return the last occurrence of weekday (0=Mon..6=Sun) in month."""
    nxt = date(year + (1 if month == 12 else 0), 1 if month == 12 else month + 1, 1)
    last = nxt - timedelta(days=1)
    offset = (last.weekday() - weekday) % 7
    return last - timedelta(days=offset)


def _us_federal_holidays(year: int) -> Set[date]:
    """Return actual + observed dates for all 11 US federal holidays in `year`."""
    holidays: Set[date] = {
        _nth_weekday(year, 1, 0, 3),    # Martin Luther King Jr. Day (3rd Mon Jan)
        _nth_weekday(year, 2, 0, 3),    # Presidents' Day (3rd Mon Feb)
        _last_weekday(year, 5, 0),      # Memorial Day (Last Mon May)
        _nth_weekday(year, 9, 0, 1),    # Labor Day (1st Mon Sep)
        _nth_weekday(year, 10, 0, 2),   # Columbus / Indigenous Peoples' Day (2nd Mon Oct)
        _nth_weekday(year, 11, 3, 4),   # Thanksgiving Day (4th Thu Nov)
    }
    fixed = [
        date(year, 1, 1),               # New Year's Day
        date(year, 6, 19),              # Juneteenth
        date(year, 7, 4),               # Independence Day
        date(year, 11, 11),             # Veterans Day
        date(year, 12, 25),             # Christmas Day
    ]
    for d in fixed:
        holidays.add(d)
        if d.weekday() == 5:            # Saturday -> observed Friday
            holidays.add(d - timedelta(days=1))
        elif d.weekday() == 6:          # Sunday -> observed Monday
            holidays.add(d + timedelta(days=1))
    # If next year's New Year's Day is Saturday, Dec 31 of this year is observed
    next_nyd = date(year + 1, 1, 1)
    if next_nyd.weekday() == 5:
        holidays.add(date(year, 12, 31))
    return holidays


def is_us_federal_holiday(d: date) -> bool:
    return d in _us_federal_holidays(d.year)


def _parse_time_window(spec: str) -> Optional[Tuple[int, int]]:
    """Parse 'HH:MM-HH:MM' into (start_minutes, end_minutes)."""
    if not isinstance(spec, str) or "-" not in spec:
        return None
    try:
        start_s, end_s = spec.strip().split("-", 1)
        sh, sm = [int(x) for x in start_s.strip().split(":", 1)]
        eh, em = [int(x) for x in end_s.strip().split(":", 1)]
        return sh * 60 + sm, eh * 60 + em
    except Exception:
        return None


def _in_windows(now_minutes: int, raw: Any) -> bool:
    if not raw:
        return False
    specs = raw if isinstance(raw, list) else [raw]
    for spec in specs:
        win = _parse_time_window(spec)
        if win and win[0] <= now_minutes <= win[1]:
            return True
    return False


def _route_key(origin: Dict[str, Any], dest: Dict[str, Any]) -> str:
    """Identify a route by its endpoints, so editing an address invalidates what was cached for it."""
    return f"{origin.get('lat')},{origin.get('lon')}>{dest.get('lat')},{dest.get('lon')}"


class CommuteService:
    """Computes driving times from home to configured destinations (7 AM–8:30 PM every 30 min)."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.tz = ZoneInfo(settings.timezone)
        self.cache_file = Path(settings.cache_dir) / "commute_cache.json"
        self.cache_file.parent.mkdir(parents=True, exist_ok=True)
        self._osrm_cache: Dict[str, Dict[str, Any]] = {}
        self._route_keys: Dict[str, str] = {}  # route id -> endpoints its shown duration belongs to
        self._last_manual_refresh_utc: Optional[datetime] = None
        self._latest: Optional[Dict[str, Any]] = self._load_cache()

    def _load_cache(self) -> Optional[Dict[str, Any]]:
        if self.cache_file.exists():
            try:
                raw = json.loads(self.cache_file.read_text(encoding="utf-8"))
                if isinstance(raw, dict):
                    if isinstance(raw.get("osrm_cache"), dict):
                        self._osrm_cache = raw.pop("osrm_cache")
                    if isinstance(raw.get("route_keys"), dict):
                        self._route_keys = raw.pop("route_keys")
                    return raw
            except Exception:
                return None
        return None

    def _load_config(self) -> Optional[Dict[str, Any]]:
        path = Path(self.settings.commute_file)
        if not path.exists():
            return None
        try:
            raw = load_yaml_cached(path) or {}
            if isinstance(raw, dict) and raw.get("origin") and raw.get("destinations"):
                return raw
        except Exception as exc:
            logger.warning("Failed reading commute config: %s", exc)
        return None

    def is_in_active_window(self, now_local: Optional[datetime] = None) -> bool:
        """Auto-refresh only between 7:00 AM and 8:30 PM local time."""
        now_local = now_local or datetime.now(self.tz)
        mins = now_local.hour * 60 + now_local.minute
        return (7 * 60) <= mins <= (20 * 60 + 30)

    def should_use_live_traffic(
        self,
        dest: Dict[str, Any],
        now_local: Optional[datetime] = None,
    ) -> bool:
        """Check per-destination live_traffic_schedule (weekdays vs weekends/US holidays)."""
        sched = dest.get("live_traffic_schedule")
        if not isinstance(sched, dict):
            return True
        now_local = now_local or datetime.now(self.tz)
        day_name = _DAY_NAMES[now_local.weekday()]
        exclude = sched.get("exclude_days") or []
        if isinstance(exclude, str):
            exclude = [exclude]
        if day_name in {str(x).strip().lower()[:3] for x in exclude}:
            return False
        now_mins = now_local.hour * 60 + now_local.minute
        is_weekend_or_holiday = (
            now_local.weekday() >= 5 or is_us_federal_holiday(now_local.date())
        )
        if is_weekend_or_holiday:
            return _in_windows(now_mins, sched.get("weekends_holidays"))
        return _in_windows(now_mins, sched.get("weekdays"))

    def _endpoints_changed(self, origin: Dict[str, Any], dest: Dict[str, Any]) -> bool:
        known = self._route_keys.get(str(dest.get("id") or dest["name"]))
        return known is not None and known != _route_key(origin, dest)

    def addresses_changed(self) -> bool:
        """True when commute.yaml was edited so that a displayed duration belongs to an old address."""
        cfg = self._load_config()
        return bool(cfg) and any(self._endpoints_changed(cfg["origin"], d) for d in cfg["destinations"])

    def is_stale(self, ttl_seconds: int = 900) -> bool:
        """Return True if cached commute data is missing or older than ttl_seconds."""
        if not self._latest or not self._latest.get("routes"):
            return True
        synced = self._latest.get("synced_at_utc")
        if not synced:
            return True
        try:
            dt = datetime.strptime(synced, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
            return (datetime.now(timezone.utc) - dt).total_seconds() >= ttl_seconds
        except Exception:
            return True

    def manual_cooldown_remaining(self, cooldown_seconds: int = 60) -> float:
        if self._last_manual_refresh_utc is None:
            return 0.0
        elapsed = (datetime.now(timezone.utc) - self._last_manual_refresh_utc).total_seconds()
        return max(0.0, cooldown_seconds - elapsed)

    def _get_cached_osrm(
        self,
        dest: Dict[str, Any],
        ttl_seconds: int = 604800,
        origin: Optional[Dict[str, Any]] = None,
    ) -> Optional[Dict[str, Any]]:
        """Reuse static OSRM baseline duration for up to 7 days to avoid redundant OSRM calls."""
        dest_id = str(dest.get("id") or dest["name"])
        entry = self._osrm_cache.get(dest_id)
        if not isinstance(entry, dict) or entry.get("duration_min") is None:
            return None
        if origin is not None and entry.get("route_key") != _route_key(origin, dest):
            return None
        fetched = entry.get("fetched_at_utc")
        if not fetched:
            return None
        try:
            dt = datetime.strptime(fetched, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
            if (datetime.now(timezone.utc) - dt).total_seconds() >= ttl_seconds:
                return None
        except Exception:
            return None
        return {
            "id": dest_id,
            "name": dest["name"],
            "duration_min": entry["duration_min"],
            "distance_mi": entry.get("distance_mi"),
            "traffic": "typical",
            "live_traffic": False,
        }

    def get_cached(self) -> Dict[str, Any]:
        cfg = self._load_config()
        if not cfg:
            return {
                "configured": False,
                "provider": None,
                "synced_at_utc": None,
                "active_window": self.is_in_active_window(),
                "routes": [],
            }
        if self._latest:
            out = dict(self._latest)
            out["configured"] = True
            out["active_window"] = self.is_in_active_window()
            return out
        return {
            "configured": True,
            "provider": None,
            "synced_at_utc": None,
            "active_window": self.is_in_active_window(),
            "routes": [],
        }

    async def _fetch_tomtom_route(
        self,
        client: httpx.AsyncClient,
        origin: Dict[str, Any],
        dest: Dict[str, Any],
        api_key: str,
        arrive_at: Optional[datetime] = None,
    ) -> Optional[Dict[str, Any]]:
        """Drive time leaving now, or arriving at `arrive_at` (which must carry a time zone)."""
        url = TOMTOM_URL.format(
            olat=origin["lat"],
            olon=origin["lon"],
            dlat=dest["lat"],
            dlon=dest["lon"],
        )
        resp = await client.get(
            url,
            params={
                "traffic": "true",
                "travelMode": "car",
                "routeType": "fastest",
                **({"arriveAt": arrive_at.isoformat(timespec="seconds")} if arrive_at else {"departAt": "now"}),
                "key": api_key,
            },
        )
        resp.raise_for_status()
        routes = resp.json().get("routes") or []
        if not routes:
            return None
        summary = routes[0].get("summary") or {}
        dur_s = summary.get("travelTimeInSeconds")
        if dur_s is None:
            return None
        delay_s = float(summary.get("trafficDelayInSeconds") or 0)
        base_s = summary.get("noTrafficTravelTimeInSeconds")
        if base_s is None:
            base_s = max(1.0, float(dur_s) - delay_s)
        dist_m = float(summary.get("lengthInMeters") or 0)
        delay_ratio = (float(dur_s) / float(base_s)) if base_s else 1.0
        traffic = (
            "heavy"
            if delay_ratio >= 1.35 or delay_s >= 600
            else "moderate"
            if delay_ratio >= 1.15 or delay_s >= 240
            else "clear"
        )
        return {
            "id": dest.get("id") or dest["name"],
            "name": dest["name"],
            "duration_min": max(1, round(float(dur_s) / 60.0)),
            "distance_mi": round(dist_m / 1609.34, 1),
            "traffic": traffic,
            "traffic_delay_min": max(0, round(delay_s / 60.0)),
            "live_traffic": True,
        }

    async def _fetch_google_route(
        self,
        client: httpx.AsyncClient,
        origin: Dict[str, Any],
        dest: Dict[str, Any],
        api_key: str,
    ) -> Optional[Dict[str, Any]]:
        resp = await client.get(
            GOOGLE_DM_URL,
            params={
                "origins": f"{origin['lat']},{origin['lon']}",
                "destinations": f"{dest['lat']},{dest['lon']}",
                "departure_time": "now",
                "units": "imperial",
                "key": api_key,
            },
        )
        resp.raise_for_status()
        data = resp.json()
        elem = ((data.get("rows") or [{}])[0].get("elements") or [{}])[0]
        if elem.get("status") != "OK":
            return None
        dur_s = (elem.get("duration_in_traffic") or elem.get("duration") or {}).get("value")
        base_s = (elem.get("duration") or {}).get("value") or dur_s
        dist_m = (elem.get("distance") or {}).get("value") or 0
        if dur_s is None:
            return None
        delay_ratio = (dur_s / base_s) if base_s else 1.0
        traffic = "heavy" if delay_ratio >= 1.35 else "moderate" if delay_ratio >= 1.15 else "clear"
        return {
            "id": dest.get("id") or dest["name"],
            "name": dest["name"],
            "duration_min": max(1, round(dur_s / 60.0)),
            "distance_mi": round(dist_m / 1609.34, 1),
            "traffic": traffic,
            "live_traffic": True,
        }

    async def _fetch_osrm_route(
        self,
        client: httpx.AsyncClient,
        origin: Dict[str, Any],
        dest: Dict[str, Any],
    ) -> Optional[Dict[str, Any]]:
        url = OSRM_URL.format(
            olon=origin["lon"],
            olat=origin["lat"],
            dlon=dest["lon"],
            dlat=dest["lat"],
        )
        resp = await client.get(url, params={"overview": "false"})
        resp.raise_for_status()
        routes = resp.json().get("routes") or []
        if not routes:
            return None
        r0 = routes[0]
        return {
            "id": dest.get("id") or dest["name"],
            "name": dest["name"],
            "duration_min": max(1, round(float(r0["duration"]) / 60.0)),
            "distance_mi": round(float(r0["distance"]) / 1609.34, 1),
            "traffic": "typical",
            "live_traffic": False,
        }

    async def refresh(
        self,
        force_live: bool = False,
        source: str = "auto",
        tab_ttl_seconds: int = 900,
        manual_cooldown_seconds: int = 60,
    ) -> Dict[str, Any]:
        cfg = self._load_config()
        if not cfg:
            return self.get_cached()

        # On-demand Around-tab refresh: return cached if still fresh (< 15 min)
        addresses_changed = self.addresses_changed()
        if source == "tab" and not self.is_stale(tab_ttl_seconds) and not addresses_changed:
            return self.get_cached()

        # Manual refresh button: 60s debounce to prevent double-tap TomTom bursts
        if source == "manual" and self.manual_cooldown_remaining(manual_cooldown_seconds) > 0 and self._latest:
            return self.get_cached()
        if source == "manual":
            self._last_manual_refresh_utc = datetime.now(timezone.utc)

        origin = cfg["origin"]
        destinations = cfg.get("destinations") or []
        now_local = datetime.now(self.tz)
        ttkey = self.settings.tomtom_api_key.strip()
        gkey = self.settings.google_maps_api_key.strip()
        api_errors: List[str] = []
        live_providers: Set[str] = set()

        def _attach_style(route: Dict[str, Any], dest: Dict[str, Any]) -> Dict[str, Any]:
            for key in ("bg", "border", "color", "logo_url", "logo_svg"):
                if dest.get(key):
                    route[key] = dest[key]
            return route

        async def _one(client: httpx.AsyncClient, dest: Dict[str, Any]) -> Dict[str, Any]:
            use_live = force_live or self.should_use_live_traffic(dest, now_local)
            try:
                if use_live and ttkey:
                    try:
                        res = await self._fetch_tomtom_route(client, origin, dest, ttkey)
                        if res:
                            live_providers.add("TomTom")
                            return _attach_style(res, dest)
                    except httpx.HTTPStatusError as exc:
                        code = exc.response.status_code if exc.response is not None else "?"
                        if code in (401, 403, 429):
                            api_errors.append(f"TomTom HTTP {code} (auth/quota)")
                            logger.warning(
                                "TomTom API auth/quota failure (HTTP %s) for %s — falling back",
                                code,
                                dest.get("name"),
                            )
                        else:
                            api_errors.append(f"TomTom HTTP {code}")
                            logger.warning("TomTom fetch failed (HTTP %s) for %s", code, dest.get("name"))
                    except Exception as exc:
                        api_errors.append("TomTom unreachable")
                        logger.warning("TomTom fetch failed for %s: %s — falling back", dest.get("name"), safe_error(exc))
                if use_live and gkey:
                    try:
                        res = await self._fetch_google_route(client, origin, dest, gkey)
                        if res:
                            live_providers.add("Google")
                            return _attach_style(res, dest)
                    except Exception as exc:
                        api_errors.append(
                            f"Google HTTP {exc.response.status_code}"
                            if isinstance(exc, httpx.HTTPStatusError)
                            else "Google unreachable"
                        )
                        logger.warning("Google fetch failed for %s: %s — falling back", dest.get("name"), safe_error(exc))
                cached_osrm = self._get_cached_osrm(dest, origin=origin)
                if cached_osrm:
                    return _attach_style(cached_osrm, dest)
                res = await self._fetch_osrm_route(client, origin, dest)
                if res:
                    self._osrm_cache[str(res["id"])] = {
                        "duration_min": res["duration_min"],
                        "distance_mi": res.get("distance_mi"),
                        "route_key": _route_key(origin, dest),
                        "fetched_at_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                    }
                    return _attach_style(res, dest)
            except Exception as exc:
                logger.warning("Commute fetch failed for %s: %s", dest.get("name"), safe_error(exc))
            return _attach_style(
                {
                    "id": dest.get("id") or dest["name"],
                    "name": dest["name"],
                    "duration_min": None,
                    "distance_mi": None,
                    "traffic": "unknown",
                    "live_traffic": False,
                },
                dest,
            )

        async with httpx.AsyncClient(timeout=12.0) as client:
            routes = list(await asyncio.gather(*[_one(client, d) for d in destinations]))

        # Preserve last known good duration per route if a transient fetch failed (never for an old address)
        moved_ids = {d.get("id") or d["name"] for d in destinations if self._endpoints_changed(origin, d)}
        prev_by_id = {
            r.get("id"): r
            for r in ((self._latest or {}).get("routes") or [])
            if r.get("duration_min") is not None and r.get("id") not in moved_ids
        }
        merged_routes: List[Dict[str, Any]] = []
        for r in routes:
            if r.get("duration_min") is None and r.get("id") in prev_by_id:
                merged_routes.append(prev_by_id[r["id"]])
            else:
                merged_routes.append(r)

        if all(r.get("duration_min") is None for r in merged_routes) and self._latest and not moved_ids:
            return self.get_cached()

        any_live = any(r.get("live_traffic") for r in merged_routes)
        if live_providers:
            provider = f"{' + '.join(sorted(live_providers, reverse=True))} Live Traffic"
        elif any_live:  # only preserved live routes, so keep the label they were fetched under
            provider = (self._latest or {}).get("provider") or "OSRM"
        else:
            provider = "OSRM"

        payload = {
            "configured": True,
            "provider": provider,
            "synced_at_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "active_window": self.is_in_active_window(now_local),
            "last_api_error": sorted(set(api_errors))[0] if api_errors else None,
            "routes": merged_routes,
        }
        self._latest = payload
        self._route_keys = {str(d.get("id") or d["name"]): _route_key(origin, d) for d in destinations}
        try:
            to_save = dict(payload)
            to_save["osrm_cache"] = self._osrm_cache
            to_save["route_keys"] = self._route_keys
            self.cache_file.write_text(json.dumps(to_save), encoding="utf-8")
        except Exception:
            pass
        return payload
