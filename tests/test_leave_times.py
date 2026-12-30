"""Tests: 'Leave by' times on calendar events, and how rarely they are checked."""
from __future__ import annotations

import asyncio
import sys
import tempfile
import unittest
from datetime import datetime
from pathlib import Path
from unittest.mock import patch
from zoneinfo import ZoneInfo

import httpx

HUB_DIR = Path(__file__).resolve().parents[1] / "hub"
if str(HUB_DIR) not in sys.path:
    sys.path.insert(0, str(HUB_DIR))

from app import leave_times
from app.commute_service import CommuteService
from app.config import Settings
from app.leave_times import LeaveTimes, street_address

_RealAsyncClient = httpx.AsyncClient
PT = ZoneInfo("America/Los_Angeles")
POOL = "Swim Club, 5 Pool Ln, Oakland, CA 94601"
COMMUTE = """
origin: {name: Home, lat: 37.7749, lon: -122.4194}
destinations: [{id: school, name: School, lat: 37.7810, lon: -122.4110}]
"""


def at(day: int, hour: int, minute: int = 0) -> datetime:
    return datetime(2026, 12, day, hour, minute, tzinfo=PT)


class TestStreetAddress(unittest.TestCase):
    def test_starts_at_the_house_number(self) -> None:
        self.assertEqual(street_address(POOL), "5 Pool Ln, Oakland, CA 94601")
        self.assertEqual(street_address("Dr Jones\n77 Private Rd\nPortland"), "77 Private Rd, Portland")
        self.assertEqual(street_address("12 Oak St"), "12 Oak St")

    def test_other_text_is_not_an_address(self) -> None:
        for text in ("", "Backyard", "Room 4", "2 Dogs", "Paris, France", "https://zoom.us/5 Main St", "a@b.com"):
            self.assertEqual(street_address(text), "", text)


class TestLeaveTimes(unittest.TestCase):
    def setUp(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        commute = Path(tmp.name) / "commute.yaml"
        commute.write_text(COMMUTE, encoding="utf-8")
        self.cfg = Settings(_env_file=None, cache_dir=tmp.name, commute_file=str(commute), tomtom_api_key="KEY")
        self.requests: list = []
        self.minutes, self.down, self.hit_type = 22, set(), "Point Address"
        self.position = {"lat": 37.80, "lon": -122.27}
        self.svc = self._service()

    def _service(self) -> LeaveTimes:
        return LeaveTimes(self.cfg, CommuteService(self.cfg))

    def _kind(self, request: httpx.Request) -> str:
        if "osrm" in request.url.host:
            return "osrm"
        return "geocode" if "/geocode/" in request.url.path else "route"

    def _handle(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        kind = self._kind(request)
        if kind in self.down:
            return httpx.Response(503)
        if kind == "geocode":
            return httpx.Response(200, json={"results": [{"type": self.hit_type, "position": self.position}]})
        if kind == "osrm":
            return httpx.Response(200, json={"routes": [{"duration": 600, "distance": 9000}]})
        return httpx.Response(200, json={"routes": [{"summary": {"travelTimeInSeconds": self.minutes * 60}}]})

    def _sync(self, now: datetime, start: datetime = at(30, 15), location: str = POOL, **extra):
        ev = {"title": "SECRET swim", "all_day": False, "location": location, "start_iso": start.isoformat(), **extra}
        with patch.object(leave_times.time, "time", return_value=now.timestamp()), \
             patch("httpx.AsyncClient", lambda **k: _RealAsyncClient(transport=httpx.MockTransport(self._handle))):
            asyncio.run(self.svc.annotate([ev]))
        return ev.get("leave_by")

    def _count(self, kind: str) -> int:
        return sum(self._kind(r) == kind for r in self.requests)

    def test_time_is_the_start_minus_the_drive_rounded_down(self) -> None:
        self.assertEqual(self._sync(at(30, 9)), {
            "iso": at(30, 14, 35).isoformat(), "drive_min": 22, "live_traffic": True})
        route = next(r for r in self.requests if self._kind(r) == "route")
        self.assertEqual(route.url.params["arriveAt"], "2026-12-30T15:00:00-08:00")
        self.assertNotIn("departAt", route.url.params)

    def test_checked_once_a_day_before_the_event(self) -> None:
        for hour in range(6, 22):
            self.assertTrue(self._sync(at(28, hour)))
        self.assertEqual(self._count("route"), 1)
        self._sync(at(29, 6))
        self._sync(at(29, 20))
        self.assertEqual(self._count("route"), 2)
        self.assertEqual(self._count("geocode"), 1)

    def test_checked_once_an_hour_on_the_day(self) -> None:
        self._sync(at(29, 21, 50))
        for minute in range(0, 180, 10):  # calendar syncs every 10 minutes
            self._sync(at(30, 9 + minute // 60, minute % 60))
        self.assertEqual(self._count("route"), 1 + 3)
        self.minutes = 41
        self.assertEqual(self._sync(at(30, 12))["iso"], at(30, 14, 15).isoformat())

    def test_no_checks_once_it_is_time_to_leave(self) -> None:
        self._sync(at(30, 13, 30))
        self.assertTrue(self._sync(at(30, 14, 40)))
        self.assertEqual(self._count("route"), 1)
        self.assertIsNone(self._sync(at(30, 15, 1)))

    def test_restart_keeps_the_schedule(self) -> None:
        self._sync(at(30, 9))
        count, self.svc = len(self.requests), self._service()
        self.assertTrue(self._sync(at(30, 9, 30)))
        self.assertEqual(len(self.requests), count)

    def test_events_that_get_no_check(self) -> None:
        self.assertIsNone(self._sync(at(25, 9)))                               # not in view yet
        self.assertIsNone(self._sync(at(30, 9), all_day=True))
        self.assertIsNone(self._sync(at(29, 9), start=at(30, 0)))              # tail of a multi-day event
        self.assertIsNone(self._sync(at(30, 9), location="Backyard"))
        Path(self.cfg.commute_file).unlink()
        self.assertIsNone(self._sync(at(30, 9)))
        self.assertEqual(self.requests, [])

    def test_unlikely_places_are_not_routed(self) -> None:
        self.position = {"lat": 40.71, "lon": -74.0}
        self.assertIsNone(self._sync(at(30, 9)))                               # across the country
        self.hit_type = "Geography"
        self.assertIsNone(self._sync(at(30, 9), location="9 Elm St, Oakland"))
        self.assertEqual(self._count("route") + self._count("osrm"), 0)

    def test_saved_destination_needs_no_lookup(self) -> None:
        self.assertTrue(self._sync(at(30, 9), location="school"))
        self.assertEqual((self._count("geocode"), self._count("route")), (0, 1))

    def test_only_the_street_address_leaves_the_house(self) -> None:
        self._sync(at(30, 9))
        sent = " ".join(str(r.url) for r in self.requests)
        self.assertIn("Pool", sent)
        for private in ("SECRET", "Swim", "Club"):
            self.assertNotIn(private, sent)

    def test_outage_falls_back_then_waits_its_turn(self) -> None:
        self.down = {"route"}
        self.assertEqual(self._sync(at(30, 9)), {
            "iso": at(30, 14, 50).isoformat(), "drive_min": 10, "live_traffic": False})
        self.down = set()
        self.assertFalse(self._sync(at(30, 9, 30))["live_traffic"])
        self.assertTrue(self._sync(at(30, 10))["live_traffic"])
        self.down = {"route", "osrm"}
        self.assertEqual(self._sync(at(30, 11))["drive_min"], 22)              # last good time is kept

    def test_failed_lookup_is_retried_only_on_schedule(self) -> None:
        self.down = {"geocode"}
        self.assertIsNone(self._sync(at(30, 9)))
        self._sync(at(30, 9, 30))
        self.assertEqual(self._count("geocode"), 1)
        self.down = set()
        self.assertTrue(self._sync(at(30, 10)))


if __name__ == "__main__":
    unittest.main()
