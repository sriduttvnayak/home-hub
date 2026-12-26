from __future__ import annotations

import asyncio
import json
import logging
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional
from zoneinfo import ZoneInfo

import httpx
import yaml

from .config import Settings

logger = logging.getLogger("hub.commute")

OSRM_URL = "https://router.project-osrm.org/route/v1/driving/{olon},{olat};{dlon},{dlat}"
TOMTOM_URL = "https://api.tomtom.com/routing/1/calculateRoute/{olat},{olon}:{dlat},{dlon}/json"
GOOGLE_DM_URL = "https://maps.googleapis.com/maps/api/distancematrix/json"


class CommuteService:
    """Computes driving times from home to configured destinations (7 AM–8 PM every 30 min)."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.tz = ZoneInfo(settings.timezone)
        self.cache_file = Path(settings.cache_dir) / "commute_cache.json"
        self.cache_file.parent.mkdir(parents=True, exist_ok=True)
        self._latest: Optional[Dict[str, Any]] = self._load_cache()

    def _load_cache(self) -> Optional[Dict[str, Any]]:
        if self.cache_file.exists():
            try:
                return json.loads(self.cache_file.read_text(encoding="utf-8"))
            except Exception:
                return None
        return None

    def _load_config(self) -> Optional[Dict[str, Any]]:
        path = Path(self.settings.commute_file)
        if not path.exists():
            return None
        try:
            raw = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
            if isinstance(raw, dict) and raw.get("origin") and raw.get("destinations"):
                return raw
        except Exception as exc:
            logger.warning("Failed reading commute config: %s", exc)
        return None

    def is_in_active_window(self) -> bool:
        """Auto-refresh only between 7:00 AM and 8:00 PM local time."""
        now_local = datetime.now(self.tz)
        return 7 <= now_local.hour < 20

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
    ) -> Optional[Dict[str, Any]]:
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
                "departAt": "now",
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

    async def refresh(self) -> Dict[str, Any]:
        cfg = self._load_config()
        if not cfg:
            return self.get_cached()

        origin = cfg["origin"]
        destinations = cfg.get("destinations") or []
        ttkey = self.settings.tomtom_api_key.strip()
        gkey = self.settings.google_maps_api_key.strip()
        provider = (
            "TomTom Live Traffic"
            if ttkey
            else "Google Live Traffic"
            if gkey
            else "OSRM"
        )

        def _attach_style(route: Dict[str, Any], dest: Dict[str, Any]) -> Dict[str, Any]:
            for key in ("bg", "border", "color", "logo_url", "logo_svg"):
                if dest.get(key):
                    route[key] = dest[key]
            return route

        async def _one(client: httpx.AsyncClient, dest: Dict[str, Any]) -> Dict[str, Any]:
            try:
                if ttkey:
                    res = await self._fetch_tomtom_route(client, origin, dest, ttkey)
                    if res:
                        return _attach_style(res, dest)
                if gkey:
                    res = await self._fetch_google_route(client, origin, dest, gkey)
                    if res:
                        return _attach_style(res, dest)
                res = await self._fetch_osrm_route(client, origin, dest)
                if res:
                    return _attach_style(res, dest)
            except Exception as exc:
                logger.warning("Commute fetch failed for %s: %s", dest.get("name"), exc)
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

        # Preserve last known good duration per route if a transient fetch failed
        prev_by_id = {
            r.get("id"): r
            for r in ((self._latest or {}).get("routes") or [])
            if r.get("duration_min") is not None
        }
        merged_routes: List[Dict[str, Any]] = []
        for r in routes:
            if r.get("duration_min") is None and r.get("id") in prev_by_id:
                merged_routes.append(prev_by_id[r["id"]])
            else:
                merged_routes.append(r)

        if all(r.get("duration_min") is None for r in merged_routes) and self._latest:
            return self.get_cached()

        payload = {
            "configured": True,
            "provider": provider,
            "synced_at_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "active_window": self.is_in_active_window(),
            "routes": merged_routes,
        }
        self._latest = payload
        try:
            self.cache_file.write_text(json.dumps(payload), encoding="utf-8")
        except Exception:
            pass
        return payload
