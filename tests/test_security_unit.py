"""Defensive security & input-validation unit tests for Home Hub."""
from __future__ import annotations

import json
import logging
import sys
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

HUB_DIR = Path(__file__).resolve().parents[1] / "hub"
if str(HUB_DIR) not in sys.path:
    sys.path.insert(0, str(HUB_DIR))

from fastapi.testclient import TestClient

from app.config import Settings
from app.db import HubDatabase
from app.main import app, settings as app_settings
from app.mqtt_worker import MQTTWorker, TOPIC_HEALTH, TOPIC_TELEMETRY


class TestSecurityAndInputValidation(unittest.TestCase):
    def test_security_headers_present(self) -> None:
        client = TestClient(app)
        resp = client.get("/api/health")
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.headers.get("x-content-type-options"), "nosniff")
        self.assertEqual(resp.headers.get("referrer-policy"), "no-referrer")
        self.assertEqual(resp.headers.get("x-frame-options"), "SAMEORIGIN")

    def test_path_traversal_blocked_on_static_and_logos(self) -> None:
        client = TestClient(app)
        for bad_path in (
            "/static/../../.env",
            "/static/%2e%2e/%2e%2e/.env",
            "/config-logos/../../.env",
            "/config-logos/%2e%2e/calendars.yaml",
        ):
            resp = client.get(bad_path)
            self.assertIn(resp.status_code, (400, 404), f"Unexpected status for {bad_path}: {resp.status_code}")

    def test_query_param_bounds_and_sim_mode_allowlist(self) -> None:
        client = TestClient(app)
        self.assertEqual(client.get("/api/pond/history?hours=0").status_code, 422)
        self.assertEqual(client.get("/api/pond/history?hours=9999").status_code, 422)
        self.assertEqual(client.post("/api/plug/on?battery_pct=-1").status_code, 422)
        self.assertEqual(client.post("/api/plug/on?battery_pct=101").status_code, 422)
        self.assertEqual(client.post("/api/pond/simulate", json={"mode": "drop_all"}).status_code, 400)

    def test_sql_parameterization_resists_injection_strings(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            db = HubDatabase(str(Path(td) / "sec.db"))
            now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
            untrusted = "pond-1'; DROP TABLE pond_telemetry;--"
            db.insert_telemetry({
                "ts_utc": now_iso,
                "device_id": untrusted,
                "sim_mode": False,
                "metrics": {"ph": 7.1, "tds_ppm": 200, "turbidity_ntu": 2.0, "water_temp_c": 18.0},
                "alert_state": "ok",
                "sensor_fault_flags": [untrusted],
            })
            db.insert_health({
                "ts_utc": now_iso,
                "device_id": untrusted,
                "status": "online",
                "uptime_s": 100,
                "rssi_dbm": -60,
                "reset_reason": untrusted,
                "crash_count": 0,
            })
            state = db.get_latest_pond_state(stale_minutes=30)
            self.assertEqual(state["telemetry"]["device_id"], untrusted)
            self.assertEqual(len(db.get_pond_history(hours=24)), 1)

    def test_mqtt_ignores_empty_and_malformed_payloads(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            db = HubDatabase(str(Path(td) / "mqtt.db"))
            worker = MQTTWorker(Settings(cache_dir=td, mqtt_enabled=False), db, lambda msg: None)

            def deliver(topic: str, payload: bytes) -> None:
                worker._on_message(None, None, SimpleNamespace(topic=topic, payload=payload))

            with self.assertNoLogs("hub.mqtt", level="WARNING"):  # an empty message only clears a retained one
                deliver(TOPIC_TELEMETRY, b"")
                deliver(TOPIC_HEALTH, b"")
            for raw in (b"[]", b'"text"', b"123", b"null", b"{bad"):
                deliver(TOPIC_TELEMETRY, raw)
            self.assertEqual(db.get_pond_history(hours=24), [])
            self.assertEqual(db.get_latest_pond_state(30)["effective_status"], "no_data")

    def test_api_endpoints_never_leak_secrets(self) -> None:
        client = TestClient(app)
        with patch.object(app_settings, "tomtom_api_key", "SEC_TT_KEY"), \
             patch.object(app_settings, "google_maps_api_key", "SEC_GM_KEY"), \
             patch.object(app_settings, "wyze_api_key", "SEC_WYZE_KEY"), \
             patch.object(app_settings, "wyze_password", "SEC_WYZE_PW"), \
             patch.object(app_settings, "winix_password", "SEC_WINIX_PW"):
            for endpoint in ("/api/health", "/api/integrations/health"):
                body = json.dumps(client.get(endpoint).json())
                for secret in ("SEC_TT_KEY", "SEC_GM_KEY", "SEC_WYZE_KEY", "SEC_WYZE_PW", "SEC_WINIX_PW"):
                    self.assertNotIn(secret, body, f"Secret leaked in {endpoint}")

    def test_frontend_escapes_owner_chip_and_silences_httpx(self) -> None:
        family_js = (HUB_DIR / "app" / "static" / "js" / "family.js").read_text(encoding="utf-8")
        self.assertIn("escapeHtml(p.name)", family_js)
        self.assertIn("escapeHtml(p.color)", family_js)
        self.assertGreaterEqual(logging.getLogger("httpx").level, logging.WARNING)


if __name__ == "__main__":
    unittest.main()
