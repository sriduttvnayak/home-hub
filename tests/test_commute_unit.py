"""Unit tests for CommuteService scheduling, US federal holidays, caching, and traffic thresholds."""
from __future__ import annotations

import asyncio
import sys
import tempfile
import unittest
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch
from zoneinfo import ZoneInfo

HUB_DIR = Path(__file__).resolve().parents[1] / "hub"
if str(HUB_DIR) not in sys.path:
    sys.path.insert(0, str(HUB_DIR))

from app.commute_service import (
    CommuteService,
    _in_windows,
    _parse_time_window,
    _us_federal_holidays,
    is_us_federal_holiday,
)
from app.config import Settings

PT = ZoneInfo("America/Los_Angeles")


class TestUsFederalHolidays(unittest.TestCase):
    def test_federal_and_observed_holidays(self) -> None:
        h = _us_federal_holidays(2026)
        for d in (
            date(2026, 1, 1),   # New Year's Day
            date(2026, 1, 19),  # MLK Day
            date(2026, 2, 16),  # Presidents' Day
            date(2026, 5, 25),  # Memorial Day
            date(2026, 6, 19),  # Juneteenth
            date(2026, 7, 3),   # Observed Independence Day (Sat Jul 4 -> Fri Jul 3)
            date(2026, 7, 4),   # Actual Independence Day
            date(2026, 9, 7),   # Labor Day
            date(2026, 10, 12), # Columbus / Indigenous Peoples' Day
            date(2026, 11, 11), # Veterans Day
            date(2026, 11, 26), # Thanksgiving
            date(2026, 12, 25), # Christmas Day
        ):
            self.assertIn(d, h, f"Missing 2026 holiday: {d}")

        self.assertFalse(is_us_federal_holiday(date(2026, 12, 29)))  # a regular Tuesday

        # July 4, 2027 is a Sunday -> observed Monday July 5
        self.assertTrue(is_us_federal_holiday(date(2027, 7, 4)))
        self.assertTrue(is_us_federal_holiday(date(2027, 7, 5)))
        self.assertFalse(is_us_federal_holiday(date(2027, 7, 6)))

        # Jan 1, 2028 is a Saturday -> Dec 31, 2027 is observed
        self.assertTrue(is_us_federal_holiday(date(2027, 12, 31)))
        # Jan 1, 2027 is a Friday -> Dec 31, 2026 is NOT a federal holiday
        self.assertFalse(is_us_federal_holiday(date(2026, 12, 31)))


class TestTimeWindowsAndSchedules(unittest.TestCase):
    def test_time_windows(self) -> None:
        self.assertEqual(_parse_time_window("07:00-10:00"), (420, 600))
        self.assertEqual(_parse_time_window(" 08:30 - 20:30 "), (510, 1230))
        self.assertEqual(_parse_time_window("00:00-23:59"), (0, 1439))
        for bad in ("", "0700-1000", "bad", None, "25:00"):
            self.assertIsNone(_parse_time_window(bad))  # type: ignore[arg-type]

        self.assertTrue(_in_windows(420, "07:00-10:00"))
        self.assertTrue(_in_windows(600, "07:00-10:00"))
        self.assertFalse(_in_windows(601, "07:00-10:00"))
        self.assertTrue(_in_windows(1000, ["07:00-09:00", "16:00-18:00"]))
        self.assertFalse(_in_windows(700, ["07:00-09:00", "16:00-18:00"]))
        self.assertFalse(_in_windows(500, None))

    def test_excluded_days_and_missing_schedule(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            svc = CommuteService(Settings(cache_dir=td, timezone="America/Los_Angeles"))
            dest = {
                "id": "office",
                "live_traffic_schedule": {
                    "weekdays": "07:00-10:00",
                    "exclude_days": ["Friday", "WED"],
                },
            }
            self.assertFalse(svc.should_use_live_traffic(dest, datetime(2026, 12, 18, 8, 0, tzinfo=PT)))  # Fri
            self.assertFalse(svc.should_use_live_traffic(dest, datetime(2026, 12, 16, 8, 0, tzinfo=PT)))  # Wed
            self.assertTrue(svc.should_use_live_traffic(dest, datetime(2026, 12, 17, 8, 0, tzinfo=PT)))   # Thu

        with tempfile.TemporaryDirectory() as td:
            svc = CommuteService(Settings(cache_dir=td, timezone="America/Los_Angeles"))
            self.assertTrue(svc.should_use_live_traffic({"id": "any"}, datetime(2026, 12, 26, 3, 0, tzinfo=PT)))


class TestCommuteCachingAndCooldown(unittest.TestCase):
    def test_staleness_and_manual_cooldown(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            svc = CommuteService(Settings(cache_dir=td))
            self.assertTrue(svc.is_stale(900))
            fresh = datetime.now(timezone.utc) - timedelta(seconds=120)
            svc._latest = {"routes": [{"id": "a"}], "synced_at_utc": fresh.strftime("%Y-%m-%dT%H:%M:%SZ")}
            self.assertFalse(svc.is_stale(900))
            old = datetime.now(timezone.utc) - timedelta(seconds=1200)
            svc._latest["synced_at_utc"] = old.strftime("%Y-%m-%dT%H:%M:%SZ")
            self.assertTrue(svc.is_stale(900))

        with tempfile.TemporaryDirectory() as td:
            svc = CommuteService(Settings(cache_dir=td))
            self.assertEqual(svc.manual_cooldown_remaining(60), 0.0)
            svc._last_manual_refresh_utc = datetime.now(timezone.utc) - timedelta(seconds=15)
            rem = svc.manual_cooldown_remaining(60)
            self.assertGreater(rem, 40.0)
            self.assertLessEqual(rem, 46.0)
            svc._last_manual_refresh_utc = datetime.now(timezone.utc) - timedelta(seconds=90)
            self.assertEqual(svc.manual_cooldown_remaining(60), 0.0)

    def test_osrm_cache_expires_after_ttl(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            svc = CommuteService(Settings(cache_dir=td))
            dest = {"id": "gym", "name": "Gym"}
            now_str = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
            svc._osrm_cache["gym"] = {"duration_min": 12, "distance_mi": 4.2, "fetched_at_utc": now_str}
            hit = svc._get_cached_osrm(dest, ttl_seconds=604800)
            self.assertIsNotNone(hit)
            self.assertEqual(hit["duration_min"], 12)
            self.assertFalse(hit["live_traffic"])

            old_str = (datetime.now(timezone.utc) - timedelta(days=8)).strftime("%Y-%m-%dT%H:%M:%SZ")
            svc._osrm_cache["gym"]["fetched_at_utc"] = old_str
            self.assertIsNone(svc._get_cached_osrm(dest, ttl_seconds=604800))

    def test_tomtom_traffic_severity_bands(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            svc = CommuteService(Settings(cache_dir=td, tomtom_api_key="k"))
            origin = {"lat": 37.26, "lon": -121.92}
            dest = {"id": "x", "name": "X", "lat": 37.33, "lon": -121.89}

            import httpx

            async def _run_all():
                async with httpx.AsyncClient() as client:
                    for dur_s, base_s, delay_s, expected in (
                        (600, 600, 0, "clear"),
                        (900, 700, 200, "moderate"),   # ratio 1.29
                        (1000, 600, 400, "heavy"),     # ratio 1.67
                        (1900, 1800, 650, "heavy"),    # delay >= 600s
                    ):
                        class FakeResp:
                            def raise_for_status(self):
                                pass

                            def json(self):
                                return {"routes": [{"summary": {"lengthInMeters": 5000, "travelTimeInSeconds": dur_s, "noTrafficTravelTimeInSeconds": base_s, "trafficDelayInSeconds": delay_s}}]}

                        async def fake_get(self_client, url, params=None, _r=FakeResp()):
                            return _r

                        with patch.object(httpx.AsyncClient, "get", new=fake_get):
                            res = await svc._fetch_tomtom_route(client, origin, dest, "k")
                        self.assertEqual(res["traffic"], expected)

            asyncio.run(_run_all())


if __name__ == "__main__":
    unittest.main()
