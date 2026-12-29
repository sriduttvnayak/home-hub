"""Unit tests for API key expiry tracking (Wyze 1-year lifecycle) and HTTP auth/quota failures."""
from __future__ import annotations

import asyncio
import json
import logging
import sys
import tempfile
import unittest
from datetime import date, datetime, timezone
from pathlib import Path
from unittest.mock import patch

import httpx

HUB_DIR = Path(__file__).resolve().parents[1] / "hub"
if str(HUB_DIR) not in sys.path:
    sys.path.insert(0, str(HUB_DIR))

from app.api_health import build_integrations_health
from app.commute_service import CommuteService
from app.config import Settings
from app.wyze_service import WyzePlugService, compute_key_expiry, is_auth_or_expiry_error


class TestWyzeKeyExpiryUnit(unittest.TestCase):
    def test_expiry_thresholds_and_bad_dates(self) -> None:
        # Created 2026-01-01 -> expires 2027-01-01 (365 days later)
        ok = compute_key_expiry("2026-01-01", today=date(2026, 6, 1))
        self.assertEqual(ok["key_expires_on"], "2027-01-01")
        self.assertEqual(ok["key_status"], "ok")
        self.assertGreater(ok["key_days_remaining"], 30)

        warn30 = compute_key_expiry("2026-01-01", today=date(2026, 12, 2))
        self.assertEqual(warn30["key_days_remaining"], 30)
        self.assertEqual(warn30["key_status"], "expiring_soon")

        warn1 = compute_key_expiry("2026-01-01", today=date(2026, 12, 31))
        self.assertEqual(warn1["key_days_remaining"], 1)
        self.assertEqual(warn1["key_status"], "expiring_soon")

        exp0 = compute_key_expiry("2026-01-01", today=date(2027, 1, 1))
        self.assertEqual(exp0["key_days_remaining"], 0)
        self.assertEqual(exp0["key_status"], "expired")

        exp_past = compute_key_expiry("2025-01-01", today=date(2026, 12, 26))
        self.assertLess(exp_past["key_days_remaining"], 0)
        self.assertEqual(exp_past["key_status"], "expired")

        for bad in ("", "   ", "2026/01/01", "not-a-date"):
            res = compute_key_expiry(bad)
            self.assertIsNone(res["key_expires_on"])
            self.assertIsNone(res["key_days_remaining"])
            self.assertEqual(res["key_status"], "unknown")

    def test_is_auth_or_expiry_error_classification(self) -> None:
        for msg in (
            "HTTP 401 Unauthorized",
            "403 Forbidden",
            "Invalid ApiKey provided",
            "Wyze API key expired",
            "Authentication failed: invalid credentials",
            "Access denied for user",
        ):
            self.assertTrue(is_auth_or_expiry_error(RuntimeError(msg)), f"Should detect: {msg}")

        # Transient token or network errors should NOT be treated as permanent API key expiry
        for msg in (
            "ReadTimeout: timed out",
            "access_token has expired",
            "Invalid access token",
            "Connection reset by peer",
        ):
            self.assertFalse(is_auth_or_expiry_error(RuntimeError(msg)), f"Should NOT hard-fail: {msg}")

    def test_auth_errors_set_the_flag_without_a_retry(self) -> None:
        cfg = Settings(
            wyze_email="demo@example.com",
            wyze_password="secret",
            wyze_key_id="kid",
            wyze_api_key="old-key",
            wyze_key_created_date="2025-01-01",
        )
        svc = WyzePlugService(cfg)
        calls = 0

        def fail_login():
            nonlocal calls
            calls += 1
            raise RuntimeError("401 Invalid ApiKey")

        with patch.object(svc, "_login_and_find_plug_sync", side_effect=fail_login):
            res = asyncio.run(svc.set_power(True, battery_pct=39))

        self.assertEqual(calls, 1)  # no pointless retry on expired API key
        self.assertTrue(res["auth_expired"])
        self.assertIn("developer-api-console.wyze.com", res["error"])
        self.assertEqual(res["key_status"], "expired")

        cfg = Settings(
            wyze_email="demo@example.com",
            wyze_password="secret",
            wyze_key_id="kid",
            wyze_api_key="expired-key",
        )
        svc = WyzePlugService(cfg)
        with patch.object(svc, "_login_and_find_plug_sync", side_effect=RuntimeError("403 Forbidden")):
            res = asyncio.run(svc.refresh())
        self.assertTrue(res["auth_expired"])
        self.assertIsNotNone(res["error"])

    def test_unreadable_wyze_device_is_skipped_and_records_stay_out_of_the_log(self) -> None:
        from app import main  # noqa: F401  (sets the log levels)
        from wyze_sdk.models.devices import DeviceParser

        records = [{"mac": "AABBCC000001"}, {"mac": "AABBCC000002", "nickname": "New thing", "product_type": "Common", "product_model": "NEW", "enr": "made-up"}]

        class FakeClient:
            def devices_list(self):
                return [DeviceParser.parse(r) for r in records]

        with tempfile.TemporaryDirectory() as td:
            svc = WyzePlugService(Settings(_env_file=None, cache_dir=td))
            svc._client = FakeClient()
            with self.assertNoLogs():
                found = asyncio.run(svc.list_devices())
        self.assertEqual([d["name"] for d in found], ["New thing"])

    def test_login_lines_stay_in_the_log(self) -> None:
        """deploy-and-check.sh counts them."""
        from app import main  # noqa: F401  (sets the log levels)

        self.assertTrue(logging.getLogger("wyze_sdk.service.base").isEnabledFor(logging.INFO))
        self.assertFalse(logging.getLogger("wyze_sdk.models.devices.plugs").isEnabledFor(logging.WARNING))

    def test_old_on_off_state_is_not_shown_as_current(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            svc = WyzePlugService(Settings(_env_file=None, cache_dir=td))
            lamp = {"mac": "AABBCC000001", "name": "Lamp", "group": "plugs", "is_on": True}
            svc._client = object()
            with patch.object(svc, "_list_devices_sync", return_value=[lamp]):
                self.assertEqual(asyncio.run(svc.list_devices()), [lamp])
            with patch.object(svc, "_list_devices_sync", side_effect=RuntimeError("away")):
                self.assertEqual(asyncio.run(svc.list_devices()), [{**lamp, "is_on": None}])
            svc._client = None  # the session was dropped
            self.assertEqual(asyncio.run(svc.list_devices()), [{**lamp, "is_on": None}])

    def test_transient_access_token_error_retries_once_and_recovers(self) -> None:
        cfg = Settings(
            wyze_email="demo@example.com",
            wyze_password="secret",
            wyze_key_id="kid",
            wyze_api_key="valid-key",
        )
        svc = WyzePlugService(cfg)
        attempts = 0

        class FakePlugs:
            def turn_on(self, device_mac, device_model):
                nonlocal attempts
                attempts += 1
                if attempts == 1:
                    raise RuntimeError("Invalid access token")

        class FakeClient:
            plugs = FakePlugs()

        def ensure():
            svc._client = FakeClient()
            svc._plug_mac = "AA:BB"
            svc._plug_model = "WLPP1"
            svc._plug_name = "iPad Plug"

        with patch.object(svc, "_ensure_client_sync", side_effect=ensure):
            res = asyncio.run(svc.set_power(True, battery_pct=40))

        self.assertEqual(attempts, 2)
        self.assertFalse(res["auth_expired"])
        self.assertIsNone(res["error"])
        self.assertTrue(res["is_on"])


class TestTomTomExpiryAndQuotaFallback(unittest.TestCase):
    def test_tomtom_401_403_429_falls_back_to_osrm(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            commute_yaml = Path(td) / "commute.yaml"
            commute_yaml.write_text(
                "origin:\n  lat: 37.77\n  lon: -122.42\n"
                "destinations:\n"
                "  - id: office\n    name: Office\n    lat: 37.79\n    lon: -122.40\n",
                encoding="utf-8",
            )
            for status_code in (401, 403, 429):
                svc = CommuteService(
                    Settings(cache_dir=td, commute_file=str(commute_yaml), tomtom_api_key="bad-key", google_maps_api_key="")
                )
                svc._osrm_cache = {}
                req = httpx.Request("GET", "https://api.tomtom.com/routing/1/calculateRoute/x/json")
                err_resp = httpx.Response(status_code=status_code, request=req)

                async def fail_tomtom(client, origin, dest, api_key, _r=err_resp):
                    raise httpx.HTTPStatusError(f"HTTP {status_code}", request=req, response=_r)

                async def fake_osrm(client, origin, dest):
                    return {"id": "office", "name": "Office", "duration_min": 14, "distance_mi": 5.2, "traffic": "typical", "live_traffic": False}

                with patch.object(svc, "_fetch_tomtom_route", side_effect=fail_tomtom), \
                     patch.object(svc, "_fetch_osrm_route", side_effect=fake_osrm):
                    out = asyncio.run(svc.refresh(force_live=True, source="auto"))

                r0 = out["routes"][0]
                self.assertEqual(r0["duration_min"], 14)
                self.assertFalse(r0["live_traffic"])
                self.assertEqual(out["provider"], "OSRM")
                self.assertEqual(out["last_api_error"], f"TomTom HTTP {status_code} (auth/quota)")


class TestAllIntegrationsHealth(unittest.TestCase):
    def _cfg(self) -> Settings:
        return Settings(
            tomtom_api_key="SECRET_TOMTOM_123",
            google_maps_api_key="SECRET_GOOGLE_456",
            winix_password="SECRET_WINIX_PW",
            wyze_api_key="SECRET_WYZE_KEY",
            wyze_password="SECRET_WYZE_PW",
        )

    def _healthy_inputs(self, now_iso: str):
        return dict(
            calendar_data={"demo_mode": False, "synced_at_utc": now_iso, "people": [{"name": "A"}]},
            weather_data={"synced_at_utc": now_iso, "aqi": {"us_aqi": 25}},
            stocks_data={"synced_at_utc": now_iso, "pinned": [{"symbol": "VTI"}], "watchlist": [], "market_state": "Closed"},
            commute_data={"configured": True, "provider": "TomTom Live Traffic", "synced_at_utc": now_iso, "routes": [{"id": "a"}]},
            winix_data={"configured": True, "synced_at_utc": now_iso, "devices": [{"id": "w1"}]},
            dyson_data={"configured": True, "synced_at_utc": now_iso, "devices": [{"id": "d1"}]},
            shark_data={"configured": True, "synced_at_utc": now_iso, "error": None},
            lennox_data={"configured": True, "synced_at_utc": now_iso, "error": None},
            wyze_data={"configured": True, "key_status": "ok", "key_days_remaining": 300, "key_expires_on": "2027-10-22"},
        )

    def test_all_healthy_and_no_secret_leakage(self) -> None:
        now = datetime(2026, 12, 26, 22, 0, tzinfo=timezone.utc)
        now_iso = now.strftime("%Y-%m-%dT%H:%M:%SZ")
        report = build_integrations_health(self._cfg(), now_utc=now, **self._healthy_inputs(now_iso))
        self.assertEqual(report["overall_status"], "ok")
        self.assertEqual(report["summary"]["total"], 9)
        self.assertEqual(report["summary"]["ok"], 9)
        serialized = json.dumps(report)
        for secret in ("SECRET_TOMTOM_123", "SECRET_GOOGLE_456", "SECRET_WINIX_PW", "SECRET_WYZE_KEY", "SECRET_WYZE_PW"):
            self.assertNotIn(secret, serialized)

    def test_detects_expired_and_expiring_keys(self) -> None:
        now = datetime(2026, 12, 26, 22, 0, tzinfo=timezone.utc)
        now_iso = now.strftime("%Y-%m-%dT%H:%M:%SZ")
        data = self._healthy_inputs(now_iso)
        data["wyze_data"] = {"configured": True, "auth_expired": True, "key_status": "expired", "key_days_remaining": -2, "error": "Wyze API key expired"}
        data["commute_data"]["last_api_error"] = "TomTom HTTP 401 (auth/quota)"
        data["winix_data"]["error"] = "403 Forbidden"
        data["weather_data"]["synced_at_utc"] = "2026-12-25T00:00:00Z"  # stale > 6h

        report = build_integrations_health(self._cfg(), now_utc=now, **data)
        self.assertEqual(report["overall_status"], "error")
        by_svc = {s["service"]: s for s in report["services"]}
        self.assertEqual(by_svc["wyze"]["status"], "error")
        self.assertEqual(by_svc["commute"]["status"], "error")
        self.assertEqual(by_svc["winix"]["status"], "error")
        self.assertEqual(by_svc["weather"]["status"], "warn")

        now = datetime(2026, 12, 26, 22, 0, tzinfo=timezone.utc)
        now_iso = now.strftime("%Y-%m-%dT%H:%M:%SZ")
        data = self._healthy_inputs(now_iso)
        data["wyze_data"] = {"configured": True, "key_status": "expiring_soon", "key_days_remaining": 14, "key_expires_on": "2027-01-09"}
        report = build_integrations_health(self._cfg(), now_utc=now, **data)
        self.assertEqual(report["overall_status"], "warn")
        self.assertEqual(report["summary"]["warning"], 1)


if __name__ == "__main__":
    unittest.main()
