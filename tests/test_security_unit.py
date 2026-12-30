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
        for path in ("/", "/todo", "/api/health"):
            resp = client.get(path)
            self.assertEqual(resp.status_code, 200)
            self.assertEqual(resp.headers.get("x-content-type-options"), "nosniff")
            self.assertEqual(resp.headers.get("referrer-policy"), "no-referrer")
            self.assertEqual(resp.headers.get("x-frame-options"), "SAMEORIGIN")
            csp = resp.headers.get("content-security-policy", "")
            self.assertIn("script-src 'self'", csp)
            self.assertNotIn("script-src 'self' 'unsafe-inline'", csp)
            self.assertIn("object-src 'none'", csp)
            self.assertIn("camera=()", resp.headers.get("permissions-policy", ""))

    def test_no_inline_scripts_in_html(self) -> None:
        import re

        for html_name in ("index.html", "todo.html"):
            html = (HUB_DIR / "app" / "static" / html_name).read_text(encoding="utf-8")
            # Every <script> tag must have a src= attribute (required by strict script-src 'self')
            for tag in re.findall(r"<script\b[^>]*>", html, re.IGNORECASE):
                self.assertIn("src=", tag, f"Inline script found in {html_name}: {tag}")

    def test_config_logos_blocks_symlinks_and_non_images(self) -> None:
        client = TestClient(app)
        with tempfile.TemporaryDirectory() as td:
            logos = Path(td) / "logos"
            logos.mkdir()
            secret = Path(td) / "secret.png"
            secret.write_bytes(b"SECRET")
            (logos / "escape.png").symlink_to(secret)
            (logos / "notes.txt").write_text("not an image", encoding="utf-8")
            (logos / "ok.png").write_bytes(b"\x89PNG\r\n\x1a\n")
            with patch.object(app_settings, "logos_dir", str(logos)):
                self.assertEqual(client.get("/config-logos/escape.png").status_code, 404)
                self.assertEqual(client.get("/config-logos/notes.txt").status_code, 404)
                self.assertEqual(client.get("/config-logos/ok.png").status_code, 200)

    def test_safe_error_redacts_tokens_passwords_and_urls(self) -> None:
        from app.safe_errors import redact_urls, safe_error

        raw = "Failed calling https://user:pw@example.com/cal.ics?key=abc Bearer eyJhbGciOiJIUzI1NiJ9 api_key=SECRET123 password='my_pw'"
        cleaned = redact_urls(raw)
        for secret in ("user:pw", "cal.ics", "eyJhbGciOiJIUzI1NiJ9", "SECRET123", "my_pw"):
            self.assertNotIn(secret, cleaned)
        self.assertNotIn("SECRET_TOK", safe_error(RuntimeError("access_token=SECRET_TOK")))

    def test_yaml_cache_reuses_unchanged_and_isolates_copies(self) -> None:
        import stat
        import yaml
        from app.yaml_cache import load_yaml_cached, write_private_json

        with tempfile.TemporaryDirectory() as td:
            cfg = Path(td) / "test.yaml"
            cfg.write_text("items:\n  - name: a\n", encoding="utf-8")
            with patch.object(yaml, "safe_load", wraps=yaml.safe_load) as spy:
                first = load_yaml_cached(cfg)
                first["items"].append({"name": "mutated"})
                second = load_yaml_cached(cfg)
                self.assertEqual(spy.call_count, 1)
                self.assertEqual(second, {"items": [{"name": "a"}]})
                cfg.write_text("items:\n  - name: b\n  - name: c\n", encoding="utf-8")
                third = load_yaml_cached(cfg)
                self.assertEqual(spy.call_count, 2)
                self.assertEqual(len(third["items"]), 2)

            secret_json = Path(td) / "auth.json"
            write_private_json(secret_json, {"token": "abc"})
            self.assertEqual(stat.S_IMODE(secret_json.stat().st_mode), 0o600)
            self.assertFalse(secret_json.with_suffix(".json.tmp").exists())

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
        around_js = (HUB_DIR / "app" / "static" / "js" / "around.js").read_text(encoding="utf-8")
        ops_js = (HUB_DIR / "app" / "static" / "js" / "ops.js").read_text(encoding="utf-8")
        self.assertIn("escapeHtml(p.name)", family_js)
        self.assertIn("escapeHtml(p.color)", family_js)
        self.assertIn("escapeHtml(t.display)", family_js)
        self.assertIn("escapeHtml(o.name)", family_js)
        self.assertIn("_safeLogoUrl", around_js)
        self.assertIn("escapeHtml(d.air_quality)", ops_js)
        self.assertGreaterEqual(logging.getLogger("httpx").level, logging.WARNING)


if __name__ == "__main__":
    unittest.main()
