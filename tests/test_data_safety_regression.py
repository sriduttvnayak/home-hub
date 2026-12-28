"""Regression tests: URL/secret leaks, MQTT poison messages, partial calendar outages, wrong-plug fallback."""
from __future__ import annotations

import asyncio
import json
import sys
import tempfile
import types
import unittest
from datetime import datetime
from pathlib import Path
from unittest.mock import patch
from zoneinfo import ZoneInfo

import httpx
import paho.mqtt.client as mqtt

HUB_DIR = Path(__file__).resolve().parents[1] / "hub"
if str(HUB_DIR) not in sys.path:
    sys.path.insert(0, str(HUB_DIR))

from app import calendar_service, commute_service, main
from app.api_health import build_integrations_health
from app.calendar_service import CalendarService
from app.commute_service import CommuteService
from app.config import Settings
from app.db import HubDatabase
from app.mqtt_worker import MQTTWorker
from app.wyze_service import WyzePlugService

_RealAsyncClient = httpx.AsyncClient


def _mock_http(module, handler):
    """Route a service's httpx traffic to `handler` instead of the network."""
    return patch.object(
        module.httpx, "AsyncClient", lambda **kw: _RealAsyncClient(transport=httpx.MockTransport(handler))
    )


def _ics(title: str) -> bytes:
    day = datetime.now(ZoneInfo("America/Los_Angeles")).strftime("%Y%m%d")
    return (
        "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:test\r\nBEGIN:VEVENT\r\n"
        f"UID:{title}\r\nDTSTART:{day}T120000\r\nDTEND:{day}T130000\r\nSUMMARY:{title}\r\n"
        "END:VEVENT\r\nEND:VCALENDAR\r\n"
    ).encode()


class TestCalendarFeedFailures(unittest.TestCase):
    def setUp(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)
        self.cfg = Settings(
            _env_file=None, cache_dir=tmp.name, calendars_file=str(self.dir / "cal.yaml"),
            timezone="America/Los_Angeles",
        )
        self._write_feeds("SECRET-B")
        self.failing: set = set()

    def _write_feeds(self, b_token: str) -> None:
        (self.dir / "cal.yaml").write_text(
            "calendars:\n"
            "  - {id: a, name: Ann, owner: Ann, url: 'https://cal.test/SECRET-A/basic.ics'}\n"
            f"  - {{id: b, name: Bob, owner: Bob, url: 'https://cal.test/{b_token}/basic.ics'}}\n",
            encoding="utf-8",
        )

    def _refresh(self, svc: CalendarService) -> dict:
        def handler(req: httpx.Request) -> httpx.Response:
            who = "A" if "SECRET-A" in str(req.url) else "B"
            return httpx.Response(404) if who in self.failing else httpx.Response(200, content=_ics(f"Event {who}"))

        with _mock_http(calendar_service, handler):
            return asyncio.run(svc.refresh())

    @staticmethod
    def _titles(payload: dict) -> list:
        return sorted(e["title"] for e in payload["events"])

    def test_failed_feed_url_never_reaches_logs_api_or_disk(self) -> None:
        self.failing = {"B"}
        svc = CalendarService(self.cfg)
        with self.assertLogs("hub.calendar", "WARNING") as logs:
            self._refresh(svc)
        exposed = json.dumps(svc.get_cached()) + "\n".join(logs.output)
        exposed += (self.dir / "calendar_cache.json").read_text(encoding="utf-8")
        self.assertNotIn("SECRET-B", exposed)
        self.assertIn("404", svc.get_cached()["errors"][0])

    def test_urls_in_old_cache_files_are_redacted_on_load(self) -> None:
        old = {"events": [], "errors": ["Bob: 404 for url 'https://cal.test/SECRET-B/basic.ics'"]}
        (self.dir / "calendar_cache.json").write_text(json.dumps(old), encoding="utf-8")
        self.assertNotIn("SECRET-B", json.dumps(CalendarService(self.cfg).get_cached()))

    def test_one_failing_feed_keeps_its_events_even_after_restart(self) -> None:
        self.assertEqual(self._titles(self._refresh(CalendarService(self.cfg))), ["Event A", "Event B"])
        self.failing = {"B"}
        svc = CalendarService(self.cfg)  # restart: last good events must come from disk
        for _ in range(2):  # and must survive repeated failures
            out = self._refresh(svc)
            self.assertEqual(self._titles(out), ["Event A", "Event B"])
            self.assertTrue(out["stale_cache"])
        self.assertNotIn("source_events", svc.get_cached())
        self.failing = set()
        out = self._refresh(svc)
        self.assertFalse(out["stale_cache"])
        self.assertEqual(out["errors"], [])

    def test_replaced_feed_does_not_revive_old_events(self) -> None:
        svc = CalendarService(self.cfg)
        self._refresh(svc)
        self._write_feeds("NEW-FEED")
        self.failing = {"B"}
        self.assertEqual(self._titles(self._refresh(svc)), ["Event A"])

    def test_health_reports_failing_feed(self) -> None:
        self.failing = {"B"}
        report = build_integrations_health(self.cfg, self._refresh(CalendarService(self.cfg)), {}, {}, {}, {}, {}, {})
        cal = next(c for c in report["services"] if c["service"] == "calendar")
        self.assertEqual(cal["status"], "warn")
        self.assertIn("Bob", cal["detail"])


class TestUrlRedaction(unittest.TestCase):
    def test_google_key_and_home_coordinates_not_logged(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            cfg_file = Path(td) / "commute.yaml"
            cfg_file.write_text(
                "origin: {lat: 37.1234, lon: -122.0}\n"
                "destinations:\n  - {id: o, name: Office, lat: 37.1, lon: -122.1}\n",
                encoding="utf-8",
            )
            svc = CommuteService(
                Settings(_env_file=None, cache_dir=td, commute_file=str(cfg_file),
                         tomtom_api_key="", google_maps_api_key="SEC_GM_KEY")
            )
            with _mock_http(commute_service, lambda req: httpx.Response(403)):
                with self.assertLogs("hub.commute", "WARNING") as logs:
                    asyncio.run(svc.refresh(force_live=True))
            text = "\n".join(logs.output)
            self.assertIn("403", text)
            self.assertNotIn("SEC_GM_KEY", text)
            self.assertNotIn("37.1234", text)

    def test_redacts_all_url_shapes(self) -> None:
        from app.safe_errors import redact_urls

        for raw in (
            "failed for 'webcal://p01.icloud.com/published/2/TOKEN'",
            "at HTTPS://user:TOKEN@host/x",
            "HTTPSConnectionPool(host='h', port=443): Max retries exceeded with url: /ical/TOKEN (timeout)",
        ):
            self.assertNotIn("TOKEN", redact_urls(raw))


class TestMqttPoisonMessages(unittest.TestCase):
    def test_bad_message_is_dropped_and_next_one_is_stored(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            db = HubDatabase(str(Path(td) / "m.db"))

            async def on_update(_msg: dict) -> None:
                return None

            worker = MQTTWorker(Settings(_env_file=None), db, on_update)
            client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
            client.on_message = worker._on_message

            def deliver(topic: str, payload: dict) -> None:
                msg = mqtt.MQTTMessage(topic=topic.encode())
                msg.payload = json.dumps(payload).encode()
                # paho's own dispatch: anything raised here would kill its network thread
                client._handle_on_message(msg)

            with self.assertLogs("hub.mqtt", "WARNING") as logs:
                deliver("pond/telemetry", {"metrics": "oops"})
                deliver("pond/telemetry", {"metrics": {"ph": {"value": 7}}})
                deliver("pond/health", {"uptime_s": [1]})
            self.assertEqual(len(logs.output), 3)
            deliver("pond/telemetry", {"metrics": {"ph": 7.2}})
            self.assertEqual([p["ph"] for p in db.get_pond_history()], [7.2])


class TestWyzePlugSelection(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)

    def _set_power(self, plug_name: str) -> tuple:
        switched: list = []
        logins: list = []

        def plug(name: str, mac: str):
            return types.SimpleNamespace(
                nickname=name, mac=mac, product=types.SimpleNamespace(model="WLPP1"), is_on=False, is_online=True
            )

        class FakeClient:
            def __init__(self, token=None) -> None:
                self.plugs = types.SimpleNamespace(
                    list=lambda: [plug("Fish Tank 401", "m1"), plug("iPad Charger", "m2")],
                    turn_on=lambda device_mac, device_model: switched.append(device_mac),
                )

            def login(self, **_kw) -> dict:
                logins.append(1)
                return {"access_token": "t"}

        async def run() -> dict:
            svc = WyzePlugService(
                Settings(_env_file=None, cache_dir=self._tmp.name, wyze_email="e", wyze_password="p",
                         wyze_key_id="k", wyze_api_key="a", wyze_plug_name=plug_name)
            )
            return await svc.set_power(True)

        with patch("wyze_sdk.Client", FakeClient):
            return asyncio.run(run()), switched, len(logins)

    def test_unmatched_name_switches_nothing(self) -> None:
        state, switched, logins = self._set_power("iPad Chargr")
        self.assertEqual(switched, [])
        self.assertIn("iPad Charger", state["error"])  # tells the user the valid names
        self.assertFalse(state["auth_expired"])  # "401" in a plug name is not an auth failure
        self.assertEqual(logins, 1)

    def test_matching_and_blank_names_still_work(self) -> None:
        self.assertEqual(self._set_power(" ipad charger ")[1], ["m2"])
        self.assertEqual(self._set_power("")[1], ["m1"])


class TestPlugSwitchResponse(unittest.TestCase):
    def _post(self, path: str, configured: bool = True, failure: Exception = None):
        from fastapi.testclient import TestClient

        creds = {f"wyze_{k}": "x" for k in ("email", "password", "key_id", "api_key")} if configured else {}
        blank = {f"wyze_{k}": "" for k in ("email", "password", "key_id", "api_key")}

        async def build() -> WyzePlugService:
            return WyzePlugService(Settings(_env_file=None, **{**blank, **creds}))

        svc = asyncio.run(build())

        def switch(turn_on: bool) -> dict:
            if failure:
                raise failure
            return {"plug_name": "P", "is_on": turn_on, "is_online": True}

        with patch.object(svc, "_set_power_sync", side_effect=switch), patch.object(main, "wyze_service", svc):
            return TestClient(main.app).post(path)  # no lifespan: background loops stay off

    def test_success_reports_ok(self) -> None:
        for path, is_on in (("/api/plug/on", True), ("/api/plug/off", False)):
            res = self._post(path)
            self.assertEqual(res.status_code, 200)
            self.assertEqual(res.json()["result"], "ok")
            self.assertIs(res.json()["is_on"], is_on)

    def test_failure_is_not_reported_as_success(self) -> None:
        for path, word in (("/api/plug/on", "ON"), ("/api/plug/off", "OFF")):
            res = self._post(path, failure=RuntimeError("Wyze is down"))
            self.assertEqual(res.status_code, 502)
            self.assertEqual(res.json()["result"], "failed")
            self.assertEqual(res.json()["message"], f"Plug did not turn {word}: Wyze is down")
            self.assertIn("is_on", res.json())  # dashboard still renders the plug state

    def test_error_without_a_message_still_counts_as_failure(self) -> None:
        self.assertEqual(self._post("/api/plug/on", failure=TimeoutError()).json()["result"], "failed")

    def test_unconfigured_plug_reports_failure(self) -> None:
        res = self._post("/api/plug/on", configured=False)
        self.assertEqual(res.status_code, 503)
        self.assertEqual(res.json()["result"], "failed")


class TestWyzeSavedSession(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.file = Path(self._tmp.name) / "wyze_session.json"
        self.logins = 0
        self.valid = {"TOKEN-1"}
        self.failure: Exception = None

    def _status(self, **overrides) -> dict:
        """Start a fresh service (a hub restart) and read the plug once."""
        test = self

        class FakeClient:
            def __init__(self, token=None) -> None:
                def list_plugs() -> list:
                    if test.failure:
                        raise test.failure
                    if token not in test.valid:
                        raise RuntimeError("The access token has expired. Please refresh the token and try again.")
                    prop = types.SimpleNamespace(value=True)
                    return [types.SimpleNamespace(nickname="P", mac="m", is_online=True, switch_state=prop,
                                                  product=types.SimpleNamespace(model="X"))]

                self.plugs = types.SimpleNamespace(list=list_plugs)

            def login(self, **_kw) -> dict:
                test.logins += 1
                return {"access_token": f"TOKEN-{test.logins}"}

        creds = {"wyze_email": "me@test", "wyze_password": "SEC_PW", "wyze_key_id": "SEC_KID",
                 "wyze_api_key": "SEC_KEY", "wyze_plug_name": "", **overrides}

        async def run() -> dict:
            return await WyzePlugService(Settings(_env_file=None, cache_dir=self._tmp.name, **creds)).refresh()

        with patch("wyze_sdk.Client", FakeClient):
            return asyncio.run(run())

    def test_restarts_reuse_one_login(self) -> None:
        for _ in range(4):
            self.assertIs(self._status()["is_on"], True)
        self.assertEqual(self.logins, 1)

    def test_session_file_is_private_and_holds_no_credentials(self) -> None:
        out = self._status()
        self.assertEqual(self.file.stat().st_mode & 0o777, 0o600)
        self.assertEqual([p.name for p in self.file.parent.iterdir()], [self.file.name])
        text = self.file.read_text(encoding="utf-8")
        for secret in ("me@test", "SEC_PW", "SEC_KID", "SEC_KEY"):
            self.assertNotIn(secret, text)
        self.assertNotIn("TOKEN-1", json.dumps(out))

    def test_rejected_session_logs_in_once_and_is_replaced(self) -> None:
        self._status()
        self.valid = {"TOKEN-2"}
        self.assertIs(self._status()["is_on"], True)
        self.assertIs(self._status()["is_on"], True)
        self.assertEqual(self.logins, 2)

    def test_outage_or_rate_limit_keeps_session_and_does_not_log_in(self) -> None:
        import requests

        self._status()
        down = requests.exceptions.HTTPError("503", response=types.SimpleNamespace(status_code=503))
        for failure in (requests.exceptions.ConnectionError("no route"), requests.exceptions.ReadTimeout("slow"),
                        RuntimeError("429 Client Error: Too Many Requests"), down):
            self.failure = failure
            self.assertIsNotNone(self._status()["error"])
        self.failure = None
        self.assertIs(self._status()["is_on"], True)
        self.assertEqual(self.logins, 1)

    def test_wrong_plug_name_does_not_log_in_again(self) -> None:
        self._status()
        self.assertIn("No plug named", self._status(wyze_plug_name="Typo")["error"])
        self.assertEqual(self.logins, 1)

    def test_changed_credentials_or_corrupt_file_start_a_new_session(self) -> None:
        self.valid = {"TOKEN-1", "TOKEN-2", "TOKEN-3"}
        self._status()
        self._status(wyze_api_key="NEW_KEY")
        self.assertEqual(self.logins, 2)
        self.file.write_text("{broken", encoding="utf-8")
        self.assertIs(self._status()["is_on"], True)
        self.assertEqual(self.logins, 3)


class TestWyzeRateLimit(unittest.TestCase):
    def _login_attempts(self, error: Exception) -> int:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)

        async def run() -> int:
            svc = WyzePlugService(Settings(_env_file=None, cache_dir=tmp.name))
            with patch.object(svc, "_login_and_find_plug_sync", side_effect=error) as login:
                for call in (lambda: svc._set_power_sync(True), svc._refresh_status_sync):
                    with self.assertRaises(type(error)):
                        call()
                return login.call_count

        return asyncio.run(run())

    def test_rate_limited_login_is_not_retried_immediately(self) -> None:
        limited = RuntimeError("429 Client Error: Too Many Requests for url: https://auth-prod.api.wyze.com/api/user/login")
        self.assertEqual(self._login_attempts(limited), 2)  # one per call
        self.assertEqual(self._login_attempts(RuntimeError("connection reset")), 4)  # transient: still retried once


class TestPlugStateRecheck(unittest.TestCase):
    def _run_loop_once(self, state: dict, real_is_on: bool, poll_allowed: bool = True) -> tuple:
        """Run one _plug_loop pass against a plug whose real state is `real_is_on`."""
        with patch.object(WyzePlugService, "is_configured", return_value=True):
            async def run() -> tuple:
                svc = WyzePlugService(Settings(_env_file=None))
                svc._state.update(state)
                sent: list = []

                async def broadcast(msg: dict) -> None:
                    sent.append(msg)

                async def stop(_s: float) -> None:
                    raise asyncio.CancelledError

                def read_state() -> dict:
                    return {"plug_name": "P", "is_on": real_is_on, "is_online": True}

                with patch.object(svc, "_refresh_status_sync", side_effect=read_state) as read, \
                        patch.object(svc, "_set_power_sync") as switch, \
                        patch.object(main, "wyze_service", svc), \
                        patch.object(main.ws_manager, "broadcast", broadcast), \
                        patch.object(main, "_is_night_quiet_hours", return_value=not poll_allowed), \
                        patch.object(main.ws_manager, "has_clients", return_value=True), \
                        patch.object(main, "asyncio", types.SimpleNamespace(sleep=stop)):
                    try:
                        await main._plug_loop()
                    except asyncio.CancelledError:
                        pass
                switch.assert_not_called()
                return svc.get_cached(), sent, read.call_count

            return asyncio.run(run())

    def test_plug_switched_elsewhere_is_corrected_and_broadcast(self) -> None:
        state, sent, _ = self._run_loop_once({"is_on": True, "last_action": "ON (shortcut)"}, real_is_on=False)
        self.assertIs(state["is_on"], False)
        self.assertIsNotNone(state["state_checked_utc"])
        self.assertEqual([m["type"] for m in sent], ["plug_update"])
        self.assertIs(sent[0]["data"]["is_on"], False)

    def test_real_sdk_parsing_reports_true_switch_state(self) -> None:
        """wyze-sdk 2.3.19's plugs.info() always parses as OFF, so exercise the SDK's own models."""
        from wyze_sdk.models.devices import Plug

        for value in (1, 0):
            raw = {
                "mac": "m1", "nickname": "P", "product_model": "WLPP1CFH", "product_type": "Plug",
                "conn_state": 1, "device_params": {"switch_state": value},
            }
            detail = {**raw, "property_list": [{"pid": "P3", "value": str(value), "ts": 1}]}
            svc = WyzePlugService(Settings(_env_file=None))
            svc._plug_mac, svc._plug_model = "m1", "WLPP1CFH"
            svc._client = types.SimpleNamespace(
                plugs=types.SimpleNamespace(
                    list=lambda: [Plug(**raw)], info=lambda device_mac: Plug.parse(dict(detail))
                )
            )
            self.assertIs(svc._refresh_status_sync()["is_on"], bool(value))

    def test_respects_night_mode_but_checks_once_after_restart(self) -> None:
        self.assertEqual(self._run_loop_once({"is_on": True}, False, poll_allowed=False)[2], 0)
        self.assertEqual(self._run_loop_once({"is_on": None}, False, poll_allowed=False)[2], 1)

    def test_does_not_repeat_rejected_logins(self) -> None:
        self.assertEqual(self._run_loop_once({"is_on": None, "auth_expired": True}, False)[2], 0)


if __name__ == "__main__":
    unittest.main()
