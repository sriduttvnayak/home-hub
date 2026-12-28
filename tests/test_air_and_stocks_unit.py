"""Unit tests for Winix, Dyson HP04, and US stock market state logic."""
from __future__ import annotations

import sys
import unittest
from datetime import datetime
from pathlib import Path
from unittest.mock import patch
from zoneinfo import ZoneInfo

HUB_DIR = Path(__file__).resolve().parents[1] / "hub"
if str(HUB_DIR) not in sys.path:
    sys.path.insert(0, str(HUB_DIR))

from app.dyson_service import _kelvin10_to_f, _parse_int, parse_dyson_payloads
from app.stocks_service import US_MARKET_HOLIDAYS, compute_us_market_state
from app.winix_service import parse_winix_attributes

NY = ZoneInfo("America/New_York")


class TestWinixUnit(unittest.TestCase):
    def test_all_airflow_codes(self) -> None:
        expected = {
            "01": "low", "02": "medium", "03": "high",
            "05": "turbo", "06": "sleep", "99": "unknown",
        }
        for code, name in expected.items():
            res = parse_winix_attributes({"A02": "1", "A04": code, "A21": "100"})
            self.assertEqual(res["airflow"], name, f"code={code}")

    def test_filter_pct_clamped_and_invalid_hours(self) -> None:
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

    def test_aes_round_trip_if_available(self) -> None:
        try:
            from app.winix_service import _winix_decrypt, _winix_encrypt
            payload = {"hello": "winix", "n": 42}
            self.assertEqual(_winix_decrypt(_winix_encrypt(payload)), payload)
        except ImportError:
            self.skipTest("pycryptodome not installed")


class TestDysonUnit(unittest.TestCase):
    def test_parse_int_sentinels(self) -> None:
        for bad in (None, "", "INIT", "OFF", "NONE", "FAIL", "INV", "bad"):
            self.assertIsNone(_parse_int(bad), f"val={bad!r}")
        self.assertEqual(_parse_int("0042"), 42)
        self.assertEqual(_parse_int("72.8"), 72)

    def test_kelvin10_to_f(self) -> None:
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

    def test_intraday_phase_boundaries(self) -> None:
        # Regular Tuesday (2026-12-29)
        self.assertEqual(self._state_at(datetime(2026, 12, 29, 3, 59, tzinfo=NY)), "Overnight")
        self.assertEqual(self._state_at(datetime(2026, 12, 29, 4, 0, tzinfo=NY)), "Pre-Market")
        self.assertEqual(self._state_at(datetime(2026, 12, 29, 9, 29, tzinfo=NY)), "Pre-Market")
        self.assertEqual(self._state_at(datetime(2026, 12, 29, 9, 30, tzinfo=NY)), "Open")
        self.assertEqual(self._state_at(datetime(2026, 12, 29, 15, 59, tzinfo=NY)), "Open")
        self.assertEqual(self._state_at(datetime(2026, 12, 29, 16, 0, tzinfo=NY)), "After Hours")
        self.assertEqual(self._state_at(datetime(2026, 12, 29, 19, 59, tzinfo=NY)), "After Hours")
        self.assertEqual(self._state_at(datetime(2026, 12, 29, 20, 0, tzinfo=NY)), "Closed")

    def test_holiday_table_format(self) -> None:
        self.assertGreaterEqual(len(US_MARKET_HOLIDAYS), 25)
        for iso in US_MARKET_HOLIDAYS:
            parsed = datetime.strptime(iso, "%Y-%m-%d")
            self.assertIn(parsed.year, (2026, 2027, 2028))


if __name__ == "__main__":
    unittest.main()
