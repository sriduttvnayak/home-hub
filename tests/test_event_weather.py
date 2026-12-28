"""Tests: destination forecasts on calendar events."""
from __future__ import annotations

import asyncio
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import httpx

HUB_DIR = Path(__file__).resolve().parents[1] / "hub"
if str(HUB_DIR) not in sys.path:
    sys.path.insert(0, str(HUB_DIR))

from app import event_weather
from app.config import Settings
from app.event_weather import EventWeather, place_candidates

_RealAsyncClient = httpx.AsyncClient


def _town(name, admin1, cc, country, lat, lon, pop, code="PPL") -> dict:
    return {"name": name, "admin1": admin1, "country_code": cc, "country": country,
            "latitude": lat, "longitude": lon, "population": pop, "feature_code": code}


TOWNS = {
    "Portland": [_town("Portland", "Oregon", "US", "United States", 45.52, -122.68, 650000),
                 _town("Portland", "Maine", "US", "United States", 43.66, -70.26, 66000)],
    "Paris": [_town("Paris", "Texas", "US", "United States", 33.66, -95.56, 24000),
              _town("Paris", "Ile-de-France", "FR", "France", 48.85, 2.35, 2100000)],
    "Oakland": [_town("Oakland", "California", "US", "United States", 37.80, -122.27, 430000)],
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

    def _annotate(self, *events: tuple, svc: EventWeather = None) -> list:
        def handler(req: httpx.Request) -> httpx.Response:
            self.requests.append(req)
            if self.down:
                raise httpx.ConnectTimeout("slow")
            if "geocoding" in req.url.host:
                return httpx.Response(200, json={"results": TOWNS.get(req.url.params["name"], [])})
            maine = req.url.params["latitude"].startswith("43")
            return httpx.Response(200, json={"daily": {
                "time": ["2026-12-28", "2026-12-29", "2026-12-30"], "weather_code": [73, 61, 0],
                "temperature_2m_max": [30.4 if maine else 50.0, 52.0, None], "temperature_2m_min": [20.0, 41.0, None],
                "precipitation_probability_max": [80, None, 0], "uv_index_max": [1.2, 7.6, 0],
            }})

        evs = [{"title": "SECRET TITLE", "location": loc, "date": day} for loc, day in events]
        with patch.object(event_weather.httpx, "AsyncClient",
                          lambda **k: _RealAsyncClient(transport=httpx.MockTransport(handler))):
            asyncio.run((svc or EventWeather(self.cfg)).annotate(evs))
        return evs

    def test_event_gets_its_destination_and_day(self) -> None:
        a, b = self._annotate(("1 Elm St, Portland, ME 04101", "2026-12-28"), ("Paris, France", "2026-12-29"))
        self.assertEqual(a["weather"], {"place": "Portland", "high": 30, "low": 20, "label": "Snow", "icon": "snow",
                                        "precip_pct": 80, "uv_max": 1})
        self.assertEqual((b["weather"]["place"], b["weather"]["precip_pct"], b["weather"]["uv_max"]), ("Paris", None, 8))
        lats = sorted(r.url.params["latitude"] for r in self.requests if "latitude" in r.url.params)
        self.assertEqual(lats, ["43.66", "48.85"])  # Maine, not Oregon; France, not Texas

    def test_nearby_unknown_and_too_distant_events_show_nothing(self) -> None:
        evs = self._annotate(("9 Lake Ave, Oakland, CA 94601", "2026-12-28"), ("Library", "2026-12-28"),
                             ("Backyard", "2026-12-28"), ("", "2026-12-28"), ("Paris, France", "2027-01-20"),
                             ("Paris, France", "2026-12-30"))
        self.assertFalse(any("weather" in e for e in evs))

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
