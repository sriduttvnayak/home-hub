"""Reliability & failover tests for cache corruption, upstream outages, stale transitions, and pruning."""
from __future__ import annotations

import asyncio
import sys
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch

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

    def test_dyson_is_found_again_when_its_address_changes(self) -> None:
        mac, old, new, shark = "44:6f:f8:00:00:01", "192.168.1.57", "192.168.1.80", "192.168.1.77"
        arp = {old: mac, shark: "5c:c5:63:00:00:01"}
        listening = {old, shark}
        polled = []

        def poll(self, host, timeout_s=6.0):
            polled.append(host)
            return {"brand": "dyson"}

        with tempfile.TemporaryDirectory() as td, \
                patch("app.dyson_service._read_arp", lambda: dict(arp)), \
                patch("app.dyson_service._port_open", lambda h, timeout_s=2.0: h in listening), \
                patch.object(DysonService, "_poll_sync", poll):
            cfg = Settings(cache_dir=td, dyson_host=old, dyson_serial="S1", dyson_credential="x")
            svc = DysonService(cfg)
            self.assertIsNone(asyncio.run(svc.refresh())["error"])

            # It moves, and another device takes its old address: only the new address may get the login
            arp.update({old: arp[shark], new: mac})
            listening.add(new)
            polled.clear()
            self.assertIsNone(asyncio.run(svc.refresh())["error"])
            self.assertEqual(polled, [new])
            self.assertEqual(DysonService(cfg)._host, new, "new address survives a restart")
            moved_env = Settings(cache_dir=td, dyson_host="192.168.1.9", dyson_serial="S1", dyson_credential="x")
            self.assertEqual(DysonService(moved_env)._host, "192.168.1.9", "an edited .env wins")

            # Unplugged: one search, then no more until SEARCH_EVERY_S has passed
            listening.discard(new)
            polled.clear()
            with patch("app.dyson_service._find_by_mac", return_value=None) as find:
                for _ in range(3):
                    self.assertIn("Dyson", asyncio.run(svc.refresh())["error"])
                self.assertEqual(find.call_count, 1)
            self.assertEqual(polled, [])

            # Back at the same address: works at once, without waiting for the next search
            listening.add(new)
            self.assertIsNone(asyncio.run(svc.refresh())["error"])

    def test_age_seconds_clamps_future_and_handles_invalid(self) -> None:
        now = datetime(2026, 12, 26, 20, 0, tzinfo=timezone.utc)
        self.assertIsNone(_age_seconds(None, now))
        self.assertIsNone(_age_seconds("not-a-timestamp", now))
        self.assertEqual(_age_seconds("2026-12-26T22:00:00Z", now), 0)
        self.assertEqual(_age_seconds("2026-12-26T19:55:00Z", now), 300)


if __name__ == "__main__":
    unittest.main()
