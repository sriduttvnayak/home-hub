"""Unit tests for Winix, Dyson HP04, and US stock market state logic."""
from __future__ import annotations

import asyncio
import base64
import json
import os
import sys
import tempfile
import unittest
from datetime import datetime
from pathlib import Path
from unittest.mock import patch
from zoneinfo import ZoneInfo

import httpx

HUB_DIR = Path(__file__).resolve().parents[1] / "hub"
if str(HUB_DIR) not in sys.path:
    sys.path.insert(0, str(HUB_DIR))

from app.config import Settings
from app.dyson_service import _kelvin10_to_f, _parse_int, parse_dyson_payloads
from app.lennox_service import LennoxCloud, LennoxService, LoginRejected
from app.shark_service import parse_shark_status
from app.stocks_service import US_MARKET_HOLIDAYS, compute_us_market_state
from app.winix_service import parse_winix_attributes

NY = ZoneInfo("America/New_York")


class TestWinixUnit(unittest.TestCase):
    def test_status_codes_including_float_strings(self) -> None:
        expected = {
            "01": "low", "02": "medium", "03": "high",
            "05": "turbo", "06": "sleep", "99": "unknown",
        }
        for code, name in expected.items():
            res = parse_winix_attributes({"A02": "1", "A04": code, "A21": "100"})
            self.assertEqual(res["airflow"], name, f"code={code}")

        # Regression: Dining Room C545 returned S07="1.0" instead of "01"
        parsed = parse_winix_attributes(
            {"A02": "1", "A03": "01", "A04": "02", "A07": "1", "A21": "380", "S07": "1.0", "S08": "41"}
        )
        self.assertEqual(parsed["power"], "on")
        self.assertEqual(parsed["mode"], "auto")
        self.assertEqual(parsed["airflow"], "medium")
        self.assertEqual(parsed["plasma"], "on")
        self.assertEqual(parsed["air_quality"], "good")
        self.assertEqual(parsed["air_qvalue"], "41")
        self.assertEqual(parsed["filter_status"], "ok")
        self.assertGreater(parsed["filter_life_pct"], 90)

    def test_filter_life_thresholds_and_bad_hours(self) -> None:
        over = parse_winix_attributes({"A21": "99999"}, max_filter_hours=6480)
        self.assertEqual(over["filter_life_pct"], 0)
        self.assertEqual(over["filter_status"], "replace_now")

        neg = parse_winix_attributes({"A21": "-10"}, max_filter_hours=6480)
        self.assertEqual(neg["filter_hours_used"], 0)
        self.assertEqual(neg["filter_life_pct"], 100)
        self.assertEqual(neg["filter_status"], "ok")

        bad = parse_winix_attributes({"A21": "N/A"}, max_filter_hours=6480)
        self.assertIsNone(bad["filter_hours_used"])
        self.assertIsNone(bad["filter_life_pct"])
        self.assertEqual(bad["filter_status"], "unknown")

        soon = parse_winix_attributes({"A21": "5500"}, max_filter_hours=6480)
        self.assertEqual(soon["filter_status"], "replace_soon")

        now = parse_winix_attributes({"A21": "6200"}, max_filter_hours=6480)
        self.assertEqual(now["filter_status"], "replace_now")

        empty = parse_winix_attributes({"A21": ""})
        self.assertIsNone(empty["filter_life_pct"])
        self.assertEqual(empty["filter_status"], "unknown")

    def test_aes_round_trip_if_available(self) -> None:
        try:
            from app.winix_service import _winix_decrypt, _winix_encrypt
            payload = {"hello": "winix", "n": 42}
            with patch("app.winix_service.read_private_key", lambda name: "ab" * (16 if "iv" in name else 32)):  # the real key is not in git
                self.assertEqual(_winix_decrypt(_winix_encrypt(payload)), payload)
        except ImportError:
            self.skipTest("pycryptodome not installed")


class TestSharkUnit(unittest.TestCase):
    @staticmethod
    def _msg(*parts: bytes) -> bytes:
        return base64.b64encode(b"".join(parts))

    def test_battery_and_status(self) -> None:
        def battery(pct: int, charging: int = 0) -> bytes:
            return bytes([0x4A, 4, 0x08, charging, 0x40, pct])  # field 9 {1: charging, 8: percent}

        for mode, status in {6: "cleaning", 7: "returning", 13: "docked", 14: "docked", 99: "unknown"}.items():
            out = parse_shark_status(self._msg(bytes([0x20, mode]), battery(75)))
            self.assertEqual(out, {"battery_pct": 75, "charging": False, "status": status})
        out = parse_shark_status(self._msg(bytes([0x20, 7]), battery(80, charging=3)))
        self.assertEqual((out["status"], out["charging"]), ("docked", True), "charging means it is on the dock")

    def test_other_messages_are_ignored(self) -> None:
        for payload in (b"", b"not base64!", self._msg(b"\x20\x06"), self._msg(b"\x4a\x09\x40"), self._msg(b"\x4a\x02\x40\xff")):
            self.assertIsNone(parse_shark_status(payload), payload)


class TestLennoxUnit(unittest.TestCase):
    """Runs against a made-up Lennox that hands out queued answers, oldest first."""

    def setUp(self) -> None:
        self.queue, self.calls, self.valid, self.login_status = [], [], "", 200
        key = patch("app.lennox_service.read_private_key", return_value="made-up")  # the real one is not in git
        key.start()
        self.addCleanup(key.stop)

    def _answer(self, request: httpx.Request) -> httpx.Response:
        step = request.url.path.rsplit("/", 1)[-1]
        self.calls.append(step)
        if step == "authenticate":
            return httpx.Response(200, json={"serverAssigned": {"security": {"certificateToken": {"encoded": "app"}}}})
        if step == "login":
            self.assertIn(b"password=p%26%5Ex", request.content, "special characters must be escaped")
            self.valid = f"bearer {len(self.calls)}"
            return httpx.Response(self.login_status, json={
                "ServerAssignedRoot": {"serverAssigned": {"security": {"userToken": {"encoded": self.valid}}}},
                "readyHomes": {"homes": [{"systems": [{"sysId": "me"}]}]}})
        if request.headers["authorization"] != self.valid:
            return httpx.Response(401)
        if step == "requestData":
            return httpx.Response(200, json={})
        batch, self.queue = self.queue[:2], self.queue[2:]
        return httpx.Response(200, json={"messages": batch}) if batch else httpx.Response(204)

    @staticmethod
    def _zone(sender: str = "me", **status: object) -> dict:
        return {"SenderId": sender, "Data": {"zones": [{"id": 0, "status": status}]}}

    def _cloud(self) -> LennoxCloud:
        return LennoxCloud("a@b.c", "p&^x", "mapp0", transport=httpx.MockTransport(self._answer), wait_s=0)

    def test_newest_reading_wins_and_an_ended_session_signs_in_again(self) -> None:
        cloud = self._cloud()
        self.queue = [
            self._zone(temperature=66, humidity=57, tempOperation="heating", period={"systemMode": "heat", "hsp": 68, "csp": 85}),
            {"SenderId": "me", "Data": {"interfaces": [{"info": {"macAddr": "B8D7AF000001"}}]}},
            self._zone(sender="other", temperature=10),
            self._zone(temperature=68, tempOperation="off"),
        ]
        self.assertEqual(asyncio.run(cloud.read()), {
            "temp_f": 68, "humidity_pct": 57, "operation": "off", "mode": "heat", "heat_to_f": 68, "cool_to_f": None})
        self.assertEqual(cloud.mac, "b8:d7:af:00:00:01")

        self.valid, self.calls = "ended", []
        self.queue = [self._zone(temperature=69)]
        self.assertEqual(asyncio.run(cloud.read())["temp_f"], 69)
        self.assertEqual(self.calls.count("login"), 1)
        with self.assertRaises(TimeoutError):
            asyncio.run(cloud.read())  # no answer must not pass for a fresh reading

    def test_a_refused_login_is_tried_once_until_a_new_one_is_saved(self) -> None:
        self.login_status = 400
        with self.assertRaises(LoginRejected):
            asyncio.run(self._cloud().read())
        with tempfile.TemporaryDirectory() as td:
            svc = LennoxService(Settings(cache_dir=td))
            self.assertFalse(svc.get_cached()["configured"])
            svc.login_file.write_text(json.dumps({"email": "a@b.c", "password": "p&^x", "app_id": "mapp0"}), encoding="utf-8")
            self.calls = []
            with patch("app.lennox_service.LennoxCloud", lambda *a: self._cloud()):
                asyncio.run(svc.refresh())
                out = asyncio.run(svc.refresh())
                self.assertEqual((self.calls.count("login"), out["login_rejected"]), (1, True))
                self.assertNotIn("a@b.c", json.dumps(out))
                self.login_status = 200
                self.queue = [self._zone(temperature=70)]
                os.utime(svc.login_file, (1, 1))
                self.assertEqual(asyncio.run(svc.refresh())["thermostat"]["temp_f"], 70)


class TestDysonUnit(unittest.TestCase):
    def test_number_and_temperature_parsing(self) -> None:
        for bad in (None, "", "INIT", "OFF", "NONE", "FAIL", "INV", "bad"):
            self.assertIsNone(_parse_int(bad), f"val={bad!r}")
        self.assertEqual(_parse_int("0042"), 42)
        self.assertEqual(_parse_int("72.8"), 72)

        self.assertEqual(_kelvin10_to_f("2731"), 32)
        self.assertEqual(_kelvin10_to_f("2953"), 72)
        self.assertIsNone(_kelvin10_to_f("0"))
        self.assertIsNone(_kelvin10_to_f("INIT"))

    def test_fan_speed_bands_and_night_mode_override(self) -> None:
        for sp, expected in (("0002", "low"), ("0005", "medium"), ("0007", "high"), ("0010", "turbo")):
            out = parse_dyson_payloads({"product-state": {"fpwr": "ON", "fnsp": sp}}, {})
            self.assertEqual(out["airflow"], expected, f"sp={sp}")

        night = parse_dyson_payloads({"product-state": {"fpwr": "ON", "nmod": "ON", "fnsp": "0010"}}, {})
        self.assertEqual(night["mode"], "night")
        self.assertEqual(night["airflow"], "sleep")

    def test_model_name_from_product_type(self) -> None:
        for ptype, model in {"527": "Dyson HP04", "527K": "Dyson HP07", "438": "Dyson 438"}.items():
            self.assertEqual(parse_dyson_payloads({}, {}, product_type=ptype)["model"], model)

    def test_delta_list_values_use_latest_element(self) -> None:
        out = parse_dyson_payloads(
            {"product-state": {"fpwr": ["OFF", "ON"], "hflr": ["90", "15"], "cflr": ["80", "25"]}},
            {},
            warn_pct=20,
            critical_pct=10,
        )
        self.assertEqual(out["power"], "on")
        self.assertEqual(out["hepa_filter_pct"], 15)
        self.assertEqual(out["carbon_filter_pct"], 25)
        self.assertEqual(out["filter_life_pct"], 15)
        self.assertEqual(out["filter_status"], "replace_soon")


class TestStocksMarketStateUnit(unittest.TestCase):
    def _state_at(self, dt_ny: datetime, trade_ts=None) -> str:
        class FixedDT(datetime):
            @classmethod
            def now(cls, tz=None):
                return dt_ny.astimezone(tz) if tz else dt_ny.replace(tzinfo=None)

        with patch("app.stocks_service.datetime", FixedDT):
            return compute_us_market_state(latest_trade_ts=trade_ts)

    def test_market_state_through_the_week(self) -> None:
        for when, expected in (
            ((2026, 12, 29, 3, 59), "Overnight"),   # a regular Tuesday
            ((2026, 12, 29, 4, 0), "Pre-Market"),
            ((2026, 12, 29, 9, 29), "Pre-Market"),
            ((2026, 12, 29, 9, 30), "Open"),
            ((2026, 12, 29, 15, 59), "Open"),
            ((2026, 12, 29, 16, 0), "After Hours"),
            ((2026, 12, 29, 19, 59), "After Hours"),
            ((2026, 12, 29, 20, 0), "Closed"),      # maintenance pause
            ((2026, 12, 28, 20, 30), "Closed"),
            ((2026, 12, 28, 21, 0), "Overnight"),
            ((2026, 12, 27, 20, 59), "Closed"),     # Sunday, before the week opens
            ((2026, 12, 27, 21, 0), "Overnight"),
            ((2026, 12, 28, 4, 0), "Pre-Market"),
            ((2026, 12, 26, 1, 0), "Closed"),       # Saturday
            ((2026, 12, 26, 11, 0), "Closed"),
            ((2026, 12, 24, 22, 0), "Closed"),      # next day is Christmas
            ((2026, 12, 25, 1, 0), "Closed"),
            ((2026, 12, 25, 11, 0), "Closed"),
            ((2027, 1, 18, 21, 0), "Overnight"),    # holiday evening, Tuesday's trade date
        ):
            with self.subTest(when):
                self.assertEqual(self._state_at(datetime(*when, tzinfo=NY)), expected)

        # A last trade 60 minutes old during market hours means an early close
        open_dt = datetime(2026, 12, 28, 11, 0, tzinfo=NY)
        self.assertEqual(self._state_at(open_dt, int(open_dt.timestamp()) - 120), "Open")
        self.assertEqual(self._state_at(open_dt, int(open_dt.timestamp()) - 3600), "Closed")

    def test_holiday_table_format(self) -> None:
        self.assertGreaterEqual(len(US_MARKET_HOLIDAYS), 25)
        for iso in US_MARKET_HOLIDAYS:
            parsed = datetime.strptime(iso, "%Y-%m-%d")
            self.assertIn(parsed.year, (2026, 2027, 2028))


if __name__ == "__main__":
    unittest.main()
