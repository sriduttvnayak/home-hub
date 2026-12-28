"""Tests: destination forecasts on calendar events."""
from __future__ import annotations

import asyncio
import sys
import tempfile
import unittest
from datetime import datetime, timedelta
from pathlib import Path
from unittest.mock import patch
from zoneinfo import ZoneInfo

import httpx

HUB_DIR = Path(__file__).resolve().parents[1] / "hub"
if str(HUB_DIR) not in sys.path:
    sys.path.insert(0, str(HUB_DIR))

from app import event_weather
from app.config import Settings
from app.event_weather import EventWeather, place_candidates

_RealAsyncClient = httpx.AsyncClient
PT = ZoneInfo("America/Los_Angeles")


def _town(name, admin1, cc, country, lat, lon, pop, code="PPL") -> dict:
    return {"name": name, "admin1": admin1, "country_code": cc, "country": country,
            "latitude": lat, "longitude": lon, "population": pop, "feature_code": code}


TOWNS = {
    "Portland": [_town("Portland", "Oregon", "US", "United States", 45.52, -122.68, 650000),
                 _town("Portland", "Maine", "US", "United States", 43.66, -70.26, 66000)],
    "Paris": [_town("Paris", "Texas", "US", "United States", 33.66, -95.56, 24000),
              _town("Paris", "Ile-de-France", "FR", "France", 48.85, 2.35, 2100000)],
    "Oakland": [_town("Oakland", "California", "US", "United States", 37.80, -122.27, 430000)],
    "San Francisco": [_town("San Francisco", "California", "US", "United States", 37.78, -122.42, 870000)],
    "Library": [_town("Library", "Pennsylvania", "US", "United States", 40.29, -80.0, 5000)],
}


class TestPlaceParsing(unittest.TestCase):
    def test_city_is_extracted_without_the_street(self) -> None:
        for location, first in (
            ("Some Club, 1234 Orchid Blvd, Portland, ME 04101", ("Portland", "ME")),
            ("500 Main St Suite #210, Portland, OR 97201, USA", ("Portland", "OR")),
            ("Louvre, 75001 Paris, France", ("Paris", "France")),
            ("221B Baker St, London NW1 6XE, UK", ("London", "UK")),
            ("Tokyo, Japan", ("Tokyo", "Japan")),
            ("Paris", ("Paris", "")),
        ):
            with self.subTest(location):
                found = place_candidates(location)
                self.assertEqual(found[0], first)
                self.assertFalse(any("Orchid" in n or "Main" in n or "Baker" in n for n, _ in found))

    def test_links_and_emails_are_never_looked_up(self) -> None:
        for location in ("", "https://zoom.us/j/123?pwd=x", "someone@example.com"):
            self.assertEqual(place_candidates(location), [])


class TestEventWeather(unittest.TestCase):
    def setUp(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        # Home is San Francisco
        self.cfg = Settings(_env_file=None, cache_dir=tmp.name, weather_lat=37.7749, weather_lon=-122.4194)
        self.requests: list = []
        self.down = False
        self.weather: dict = {}  # (day, hour) -> overrides

    def _annotate(self, *events: tuple, svc: EventWeather = None) -> list:
        """Events are (location, day[, start hour, end hour]) in San Francisco time; no hours means all day."""
        def handler(req: httpx.Request) -> httpx.Response:
            self.requests.append(req)
            if self.down:
                raise httpx.ConnectTimeout("slow")
            if "geocoding" in req.url.host:
                return httpx.Response(200, json={"results": TOWNS.get(req.url.params["name"], [])})
            first = datetime(2026, 12, 27, tzinfo=PT)
            hours = [first + timedelta(hours=i) for i in range(24 * 5)]
            at = lambda t: self.weather.get((t.day, t.hour), {})  # noqa: E731
            return httpx.Response(200, json={"utc_offset_seconds": -8 * 3600, "hourly": {
                "time": [int(t.timestamp()) for t in hours],
                "temperature_2m": [at(t).get("temp", 50.0) for t in hours],
                "weather_code": [at(t).get("code", 0) for t in hours],
                "precipitation_probability": [at(t).get("rain", 0) for t in hours],
                "uv_index": [at(t).get("uv", 0.0) for t in hours],
                "is_day": [int(7 <= t.hour < 18) for t in hours],
            }})

        evs = []
        for loc, day, *hrs in events:
            d = datetime.fromisoformat(day).replace(tzinfo=PT)
            begin, end = (d + timedelta(hours=h) for h in (hrs or (0, 24)))
            evs.append({"title": "SECRET TITLE", "location": loc, "date": day, "all_day": not hrs,
                        "start_iso": begin.isoformat(), "end_iso": end.isoformat()})
        with patch.object(event_weather.httpx, "AsyncClient",
                          lambda **k: _RealAsyncClient(transport=httpx.MockTransport(handler))):
            asyncio.run((svc or EventWeather(self.cfg)).annotate(evs))
        return evs

    def _during(self, start: float, end: float) -> dict:
        return self._annotate(("Paris, France", "2026-12-28", start, end))[0]["weather"]

    def test_right_city_is_used_and_not_named(self) -> None:
        a, b = self._annotate(("1 Elm St, Portland, ME 04101", "2026-12-28", 9, 10), ("Paris, France", "2026-12-29"))
        self.assertEqual(a["weather"], {"temps": [50], "label": "Clear", "icon": "sun", "rain_pct": None, "uv": None})
        self.assertIn("weather", b)
        lats = sorted(r.url.params["latitude"] for r in self.requests if "latitude" in r.url.params)
        self.assertEqual(lats, ["43.66", "48.85"])  # Maine, not Oregon; France, not Texas

    def test_temperature_range_covers_only_the_event_and_only_if_over_5_degrees(self) -> None:
        self.weather = {(28, 8): {"temp": 20.0}, (28, 9): {"temp": 48.0}, (28, 10): {"temp": 51.0},
                        (28, 11): {"temp": 53.0}, (28, 12): {"temp": 54.0}, (28, 13): {"temp": 90.0}}
        self.assertEqual(self._during(9, 11)["temps"], [51])       # 48-53 is exactly 5: one number
        self.assertEqual(self._during(9, 12)["temps"], [48, 54])   # 6 apart: a range

    def test_rain_shows_above_20_percent_within_an_hour_of_the_event(self) -> None:
        self.weather = {(28, 8): {"rain": 60}, (28, 15): {"rain": 20}, (28, 18): {"rain": 21}}
        self.assertEqual(self._during(9, 10)["rain_pct"], 60)      # hour before
        self.assertIsNone(self._during(10, 11)["rain_pct"])        # two hours before
        self.assertIsNone(self._during(15, 16)["rain_pct"])        # exactly 20 is not enough
        self.assertEqual(self._during(16, 17)["rain_pct"], 21)     # hour after

    def test_uv_shows_above_3_within_an_hour_of_the_event(self) -> None:
        self.weather = {(28, 11): {"uv": 3.4}, (28, 14): {"uv": 5.8}}
        self.assertIsNone(self._during(10, 11)["uv"])              # rounds to 3
        self.assertEqual(self._during(12, 13)["uv"], 6)            # hour after
        self.assertEqual(self._during(15, 16)["uv"], 6)            # hour before
        self.assertIsNone(self._during(16, 17)["uv"])

    def test_clear_evening_shows_a_moon(self) -> None:
        self.assertEqual(self._during(19, 21)["icon"], "moon")

    def test_all_day_event_uses_only_that_day(self) -> None:
        self.weather = {(28, 0): {"temp": 40.0}, (28, 23): {"temp": 60.0}, (27, 23): {"rain": 90}, (29, 0): {"temp": 99.0, "rain": 90}}
        w = self._annotate(("Paris, France", "2026-12-28"))[0]["weather"]
        self.assertEqual((w["temps"], w["rain_pct"]), ([40, 60], None))

    def test_nearby_unknown_and_too_distant_events_show_nothing(self) -> None:
        evs = self._annotate(("9 Hill St, San Francisco, CA 94110", "2026-12-28"), ("Library", "2026-12-28"),
                             ("Backyard", "2026-12-28"), ("", "2026-12-28"), ("Paris, France", "2027-01-20"),
                             ("Paris, France", "2026-12-31", 23, 26))
        self.assertFalse(any("weather" in e for e in evs))

    def test_neighbouring_city_gets_weather(self) -> None:
        self.assertIn("weather", self._annotate(("9 Lake Ave, Oakland, CA 94601", "2026-12-28", 9, 10))[0])

    def test_only_the_city_leaves_the_house(self) -> None:
        self._annotate(("Dr Jones Clinic, 77 Private Rd, Portland, OR 97201", "2026-12-28"))
        sent = " ".join(str(r.url) for r in self.requests)
        for private in ("SECRET", "Private", "77", "Jones", "97201"):
            self.assertNotIn(private, sent)

    def test_repeat_syncs_and_restarts_use_the_cache(self) -> None:
        trip = ("Paris, France", "2026-12-28")
        self._annotate(trip, ("Backyard", "2026-12-28"))
        count = len(self.requests)
        for _ in range(3):
            self.assertIn("weather", self._annotate(trip, ("Backyard", "2026-12-28"))[0])
        self.assertEqual(len(self.requests), count)

    def test_outage_keeps_the_last_forecast_and_never_breaks_the_calendar(self) -> None:
        trip = ("Paris, France", "2026-12-28")
        self._annotate(trip)
        now = event_weather.time.time()
        self.down = True
        self.requests.clear()
        with patch.object(event_weather.time, "time", return_value=now + 4 * 3600):
            svc = EventWeather(self.cfg)
            self.assertIn("weather", self._annotate(trip, svc=svc)[0])
            self._annotate(trip, svc=svc)
        self.assertEqual(len(self.requests), 1)  # backs off instead of retrying every sync
        self.assertNotIn("weather", self._annotate(("Portland, OR", "2026-12-28"))[0])


if __name__ == "__main__":
    unittest.main()
