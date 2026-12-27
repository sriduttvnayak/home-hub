"""Reliability & failover tests for cache corruption, upstream outages, stale transitions, and pruning."""
from __future__ import annotations

import asyncio
import gzip
import os
import sys
import tempfile
import time
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

HUB_DIR = Path(__file__).resolve().parents[1] / "hub"
if str(HUB_DIR) not in sys.path:
    sys.path.insert(0, str(HUB_DIR))

from app.api_health import _age_seconds
from app.commute_service import CommuteService
from app.config import Settings
from app.db import HubDatabase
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

    def test_winix_unconfigured_does_not_raise(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            svc = WinixService(Settings(cache_dir=td, winix_username="", winix_password=""))
            out = asyncio.run(svc.refresh())
            self.assertFalse(out["configured"])
            self.assertEqual(out["devices"], [])

    def test_dyson_unconfigured_does_not_raise(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            svc = DysonService(Settings(cache_dir=td, dyson_host="", dyson_serial="", dyson_credential=""))
            out = asyncio.run(svc.refresh())
            self.assertFalse(out["configured"])
            self.assertEqual(out["devices"], [])

    def test_commute_all_routes_fail_preserves_last_good_cache(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            cy = Path(td) / "commute.yaml"
            cy.write_text(
                "origin:\n  lat: 37.26\n  lon: -121.92\n"
                "destinations:\n"
                "  - id: a\n    name: A\n    lat: 37.33\n    lon: -121.89\n",
                encoding="utf-8",
            )
            svc = CommuteService(Settings(cache_dir=td, commute_file=str(cy), tomtom_api_key="", google_maps_api_key=""))
            svc._latest = {
                "configured": True,
                "provider": "OSRM",
                "synced_at_utc": "2026-12-26T16:00:00Z",
                "routes": [{"id": "a", "name": "A", "duration_min": 11, "distance_mi": 4.0, "traffic": "typical", "live_traffic": False}],
            }
            with patch.object(svc, "_fetch_osrm_route", side_effect=RuntimeError("network down")):
                out = asyncio.run(svc.refresh(force_live=False, source="auto"))
            self.assertEqual(out["routes"][0]["duration_min"], 11)

    def test_db_transitions_online_to_stale_and_respects_offline_lwt(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            db = HubDatabase(str(Path(td) / "rel.db"))
            old_iso = (datetime.now(timezone.utc) - timedelta(minutes=45)).strftime("%Y-%m-%dT%H:%M:%SZ")
            db.insert_health({
                "ts_utc": old_iso, "device_id": "p1", "status": "online",
                "uptime_s": 500, "rssi_dbm": -65, "reset_reason": "power_on", "crash_count": 0,
            })
            st = db.get_latest_pond_state(stale_minutes=30)
            self.assertEqual(st["effective_status"], "stale")

            now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
            db.insert_health({
                "ts_utc": now_iso, "device_id": "p1", "status": "offline",
                "uptime_s": 510, "rssi_dbm": -65, "reset_reason": "lwt", "crash_count": 0,
            })
            st2 = db.get_latest_pond_state(stale_minutes=30)
            self.assertEqual(st2["effective_status"], "offline")

    def test_db_backup_prunes_old_archives(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            db = HubDatabase(str(Path(td) / "prune.db"))
            bdir = Path(td) / "backups"
            bdir.mkdir()
            stale = bdir / "hub-2020-01-01.db.gz"
            with gzip.open(stale, "wb") as gz:
                gz.write(b"old")
            old_ts = time.time() - (20 * 86400)
            os.utime(stale, (old_ts, old_ts))

            fresh = db.backup_database(str(bdir), keep_days=14)
            self.assertTrue(fresh.exists())
            self.assertFalse(stale.exists())

    def test_age_seconds_clamps_future_and_handles_invalid(self) -> None:
        now = datetime(2026, 12, 26, 20, 0, tzinfo=timezone.utc)
        self.assertIsNone(_age_seconds(None, now))
        self.assertIsNone(_age_seconds("not-a-timestamp", now))
        self.assertEqual(_age_seconds("2026-12-26T22:00:00Z", now), 0)
        self.assertEqual(_age_seconds("2026-12-26T19:55:00Z", now), 300)


if __name__ == "__main__":
    unittest.main()
