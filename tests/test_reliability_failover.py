"""Reliability & failover tests for cache corruption, upstream outages, stale transitions, and pruning."""
from __future__ import annotations

import asyncio
import sys
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path

HUB_DIR = Path(__file__).resolve().parents[1] / "hub"
if str(HUB_DIR) not in sys.path:
    sys.path.insert(0, str(HUB_DIR))

from app.api_health import _age_seconds
from app.commute_service import CommuteService
from app.config import Settings
from app.dyson_service import DysonService
from app.weather_service import WeatherService
from app.winix_service import WinixService


class TestReliabilityAndFailover(unittest.TestCase):
    def test_corrupt_disk_caches_recover_gracefully(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            for name in ("commute_cache.json", "weather_cache.json", "stocks_cache.json"):
                (Path(td) / name).write_text("{truncated-corrupt-json", encoding="utf-8")
            cfg = Settings(cache_dir=td)
            self.assertIsNone(CommuteService(cfg)._latest)
            self.assertIsNone(WeatherService(cfg)._latest)

    def test_unconfigured_purifiers_do_not_raise(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            svc = WinixService(Settings(cache_dir=td, winix_username="", winix_password=""))
            out = asyncio.run(svc.refresh())
            self.assertFalse(out["configured"])
            self.assertEqual(out["devices"], [])

        with tempfile.TemporaryDirectory() as td:
            svc = DysonService(Settings(cache_dir=td, dyson_host="", dyson_serial="", dyson_credential=""))
            out = asyncio.run(svc.refresh())
            self.assertFalse(out["configured"])
            self.assertEqual(out["devices"], [])

    def test_age_seconds_clamps_future_and_handles_invalid(self) -> None:
        now = datetime(2026, 12, 26, 20, 0, tzinfo=timezone.utc)
        self.assertIsNone(_age_seconds(None, now))
        self.assertIsNone(_age_seconds("not-a-timestamp", now))
        self.assertEqual(_age_seconds("2026-12-26T22:00:00Z", now), 0)
        self.assertEqual(_age_seconds("2026-12-26T19:55:00Z", now), 300)


if __name__ == "__main__":
    unittest.main()
