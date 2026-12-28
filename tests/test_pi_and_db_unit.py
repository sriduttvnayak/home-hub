"""Unit tests for Pi 5 metrics, SQLite WAL database, sim publisher, and night-mode gating."""
from __future__ import annotations

import gzip
import math
import os
import sys
import tempfile
import time
import unittest
from datetime import datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

HUB_DIR = Path(__file__).resolve().parents[1] / "hub"
if str(HUB_DIR) not in sys.path:
    sys.path.insert(0, str(HUB_DIR))

from app.db import HubDatabase
from app.main import _is_night_quiet_hours
from app.pi_metrics import read_pi_metrics
from app.sim_publisher import build_sim_payloads, generate_seed_series

PT = ZoneInfo("America/Los_Angeles")


class TestPiMetricsUnit(unittest.TestCase):
    def test_schema_complete_and_resilient(self) -> None:
        m = read_pi_metrics()
        for key in (
            "cpu_temp_c", "cpu_load_pct", "ram_used_pct", "ram_used_gb",
            "ram_total_gb", "disk_used_pct", "host_uptime_s", "fan_rpm",
            "wifi_rssi_dbm", "wifi_signal_pct", "undervoltage",
        ):
            self.assertIn(key, m)


class TestDbAndSimUnit(unittest.TestCase):
    def test_sim_payloads_and_seed_series_valid(self) -> None:
        for mode in ("ok", "warn", "critical", "fault", "safe_mode", "offline"):
            telem, health = build_sim_payloads(mode=mode)
            self.assertTrue(telem["sim_mode"])
            for k in ("ph", "tds_ppm", "turbidity_ntu", "water_temp_c"):
                val = telem["metrics"][k]
                if val is not None:
                    self.assertIsInstance(val, (int, float))
                    self.assertTrue(math.isfinite(val))
            if mode == "fault":
                self.assertEqual(telem["alert_state"], "OK")
                self.assertIn("ph_probe_open", telem["sensor_fault_flags"])
            if mode == "offline":
                self.assertEqual(health["status"], "offline")

        series = generate_seed_series(hours=6, interval_minutes=60)
        self.assertGreaterEqual(len(series), 5)

    def test_db_roundtrip_backup_and_pruning(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            db_path = Path(td) / "test.db"
            db = HubDatabase(str(db_path))
            now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
            db.insert_telemetry({
                "ts_utc": now_iso,
                "device_id": "pond-1",
                "sim_mode": False,
                "metrics": {"ph": 7.2, "tds_ppm": 240, "turbidity_ntu": 2.1, "water_temp_c": 18.5},
                "alert_state": "ok",
                "sensor_fault_flags": [],
            })
            db.insert_health({
                "ts_utc": now_iso,
                "device_id": "pond-1",
                "status": "online",
                "uptime_s": 1200,
                "rssi_dbm": -62,
                "reset_reason": "power_on",
                "crash_count": 0,
            })
            state = db.get_latest_pond_state(stale_minutes=30)
            self.assertEqual(state["effective_status"], "online")
            self.assertAlmostEqual(state["telemetry"]["metrics"]["ph"], 7.2, places=1)

            hist = db.get_pond_history(hours=24)
            self.assertEqual(len(hist), 1)

            backup_dir = Path(td) / "backups"
            backup_path = db.backup_database(str(backup_dir))
            self.assertIsNotNone(backup_path)
            with gzip.open(backup_path, "rb") as gz:
                header = gz.read(16)
            self.assertTrue(header.startswith(b"SQLite format 3"))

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


class TestNightQuietHoursUnit(unittest.TestCase):
    def test_default_22_to_06_wraparound(self) -> None:
        self.assertTrue(_is_night_quiet_hours(datetime(2026, 12, 26, 22, 0, tzinfo=PT)))
        self.assertTrue(_is_night_quiet_hours(datetime(2026, 12, 26, 23, 59, tzinfo=PT)))
        self.assertTrue(_is_night_quiet_hours(datetime(2026, 12, 26, 0, 0, tzinfo=PT)))
        self.assertTrue(_is_night_quiet_hours(datetime(2026, 12, 26, 5, 59, tzinfo=PT)))
        self.assertFalse(_is_night_quiet_hours(datetime(2026, 12, 26, 6, 0, tzinfo=PT)))
        self.assertFalse(_is_night_quiet_hours(datetime(2026, 12, 26, 14, 30, tzinfo=PT)))
        self.assertFalse(_is_night_quiet_hours(datetime(2026, 12, 26, 21, 59, tzinfo=PT)))


if __name__ == "__main__":
    unittest.main()
