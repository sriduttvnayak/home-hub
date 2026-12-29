"""Automated regression test suite for Home Hub (Phase 1)."""
from __future__ import annotations

import asyncio
import gzip
import os
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch
from zoneinfo import ZoneInfo

# Ensure tests never try to write to root-owned /data on CI runners or laptops
_TEST_TMP_DIR = Path(tempfile.mkdtemp(prefix="home-hub-test-"))
os.environ.setdefault("DB_PATH", str(_TEST_TMP_DIR / "hub.db"))
os.environ.setdefault("CACHE_DIR", str(_TEST_TMP_DIR / "cache"))
os.environ.setdefault("BACKUP_DIR", str(_TEST_TMP_DIR / "backups"))
os.environ.setdefault("MQTT_ENABLED", "false")

# Ensure hub/ is importable as `app.*`
REPO_ROOT = Path(__file__).resolve().parents[1]
HUB_DIR = REPO_ROOT / "hub"
if str(HUB_DIR) not in sys.path:
    sys.path.insert(0, str(HUB_DIR))

from app.calendar_service import _deduplicate_events, _parse_ics_bytes
from app.commute_service import CommuteService
from app.config import CalendarSource, Settings
from app.db import HubDatabase
from app.dyson_service import DysonService, _encode_dyson_password, parse_dyson_payloads
from app.sim_publisher import build_sim_payloads
from app.stocks_service import PINNED_TICKERS, StocksService
from app.weather_service import WeatherService


class TestCalendarRegression(unittest.TestCase):
    def test_multiday_allday_and_dedup(self) -> None:
        tz = ZoneInfo("America/Los_Angeles")
        ics = b"\r\n".join(
            [
                b"BEGIN:VCALENDAR",
                b"VERSION:2.0",
                b"BEGIN:VEVENT",
                b"SUMMARY:Winter Break",
                b"DTSTART;VALUE=DATE:20261225",
                b"DTEND;VALUE=DATE:20261227",
                b"END:VEVENT",
                b"BEGIN:VEVENT",
                b"SUMMARY:Family Dinner",
                b"DTSTART;TZID=America/Los_Angeles:20261225T180000",
                b"DTEND;TZID=America/Los_Angeles:20261225T193000",
                b"END:VEVENT",
                b"END:VCALENDAR",
            ]
        )
        src_a = CalendarSource(id="a", name="A", owner="Member A", color="#38bdf8")
        src_b = CalendarSource(id="b", name="B", owner="Family", color="#34d399")
        w_start = datetime(2026, 12, 25, 0, 0, tzinfo=tz)
        w_end = datetime(2026, 12, 28, 23, 59, tzinfo=tz)

        ev_a = _parse_ics_bytes(ics, src_a, w_start, w_end, tz)
        ev_b = _parse_ics_bytes(ics, src_b, w_start, w_end, tz)
        merged = _deduplicate_events(ev_a + ev_b)

        # 2 days of all-day Winter Break (Dec 25 & Dec 26 — exclusive DTEND Dec 27) + 1 timed dinner = 3
        self.assertEqual(len(merged), 3)
        all_day_dates = sorted(e["date"] for e in merged if e["all_day"])
        self.assertEqual(all_day_dates, ["2026-12-25", "2026-12-26"])
        dinner = next(e for e in merged if not e["all_day"])
        self.assertTrue(dinner["shared"])
        self.assertEqual(len(dinner["owners"]), 2)


class TestDysonRegression(unittest.TestCase):
    def test_hp04_state_and_env_parsing_and_password_encoding(self) -> None:
        parsed = parse_dyson_payloads(
            state_msg={
                "product-state": {
                    "fpwr": "ON",
                    "auto": "ON",
                    "nmod": "OFF",
                    "fnsp": "0004",
                    "oson": "ON",
                    "hmod": "HEAT",
                    "hmax": "2950",  # 295.0K -> ~71°F
                    "hflr": "0082",
                    "cflr": "0065",
                }
            },
            env_msg={
                "data": {
                    "tact": "2943",  # 294.3K -> ~70°F
                    "hact": "0046",
                    "pm25": "0007",
                    "pm10": "0011",
                    "va10": "0003",
                    "noxl": "0001",
                }
            },
            name="Living Room HP04",
            serial="ABC-US-1234567A",
        )
        self.assertEqual(parsed["brand"], "dyson")
        self.assertEqual(parsed["power"], "on")
        self.assertEqual(parsed["mode"], "auto")
        self.assertEqual(parsed["heat_mode"], "on")
        self.assertEqual(parsed["heat_target_f"], 71)
        self.assertEqual(parsed["temp_f"], 70)
        self.assertEqual(parsed["humidity_pct"], 46)
        self.assertEqual(parsed["pm25"], 7)
        self.assertEqual(parsed["air_quality"], "good")
        self.assertEqual(parsed["hepa_filter_pct"], 82)
        self.assertEqual(parsed["carbon_filter_pct"], 65)
        self.assertEqual(parsed["filter_life_pct"], 65)
        self.assertEqual(parsed["filter_status"], "ok")

        # Raw 8-char Wi-Fi password gets base64-SHA512 hashed; already-hashed passes through
        h = _encode_dyson_password("abcdefgh")
        self.assertEqual(len(h), 88)
        self.assertEqual(_encode_dyson_password(h), h)

        with tempfile.TemporaryDirectory() as td:
            svc = DysonService(Settings(cache_dir=td))
            self.assertFalse(svc.is_configured())


class TestStocksCacheRegression(unittest.TestCase):
    def test_partial_ticker_failure_preserves_cached_quote(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            cfg = Settings(cache_dir=td)
            svc = StocksService(cfg)
            svc._latest = {
                "market_state": "Closed",
                "synced_at_utc": "2026-12-25T00:00:00Z",
                "pinned": [{"symbol": "^IXIC", "display": "NASDAQ", "price": 20000.0, "market_time": 100}],
                "watchlist": [],
            }

            async def fake_fetch(client, sym, disp, name):
                if sym == "^IXIC":
                    return None  # simulate transient Yahoo failure on NASDAQ
                if sym == "^DJI":
                    return {"symbol": sym, "display": disp, "name": name, "price": 43000.0, "market_time": 200}
                return None

            with patch("app.stocks_service._fetch_one_quote", side_effect=fake_fetch):
                out = asyncio.run(svc.refresh())

            syms = [p["symbol"] for p in out["pinned"]]
            self.assertIn("^IXIC", syms)
            self.assertIn("^DJI", syms)
            self.assertEqual(len(PINNED_TICKERS), 6)


class TestPondDbAndMqttRegression(unittest.TestCase):
    def test_placeholder_fault_separation_stale_clear_and_backup(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            db = HubDatabase(str(Path(td) / "hub.db"))
            # Initial placeholder state
            s0 = db.get_latest_pond_state(30)
            self.assertEqual(s0["effective_status"], "no_data")
            self.assertFalse(s0["has_hardware_fault"])

            # PRD-01 fault separation: hardware fault does not trigger false water alarm
            t_fault, h_fault = build_sim_payloads(mode="fault")
            db.insert_telemetry(t_fault)
            db.insert_health(h_fault)
            s_fault = db.get_latest_pond_state(30)
            self.assertTrue(s_fault["has_hardware_fault"])
            self.assertEqual(s_fault["telemetry"]["alert_state"], "OK")
            self.assertEqual(s_fault["telemetry"]["sensor_fault_flags"], ["ph_probe_open"])

            # Clear SIM returns cleanly to no_data
            db.clear_sim_data()
            s_clean = db.get_latest_pond_state(30)
            self.assertEqual(s_clean["effective_status"], "no_data")
            self.assertFalse(s_clean["has_sim_rows"])

            # Stale detection (>30 min old)
            old_ts = datetime.now(timezone.utc) - timedelta(minutes=45)
            t_old, h_old = build_sim_payloads(mode="ok", ts=old_ts)
            t_old["sim_mode"] = False
            h_old["sim_mode"] = False
            db.insert_telemetry(t_old)
            db.insert_health(h_old)
            s_stale = db.get_latest_pond_state(30)
            self.assertEqual(s_stale["effective_status"], "stale")

            # Backup produces a valid gzipped SQLite database
            bpath = db.backup_database(str(Path(td) / "backups"))
            self.assertTrue(Path(bpath).exists())
            with gzip.open(bpath, "rb") as gz:
                header = gz.read(16)
            self.assertTrue(header.startswith(b"SQLite format 3"))


class TestCommuteAndWeatherResilience(unittest.TestCase):
    def test_commute_failures_keep_the_last_good_times(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            commute_yaml = Path(td) / "commute.yaml"
            commute_yaml.write_text(
                "origin:\n  lat: 37.7749\n  lon: -122.4194\n"
                "destinations:\n"
                "  - id: school\n    name: School\n    lat: 37.7810\n    lon: -122.4110\n"
                "  - id: office\n    name: Office\n    lat: 37.7897\n    lon: -122.3972\n",
                encoding="utf-8",
            )
            cfg = Settings(cache_dir=td, commute_file=str(commute_yaml), tomtom_api_key="", google_maps_api_key="")
            svc = CommuteService(cfg)
            svc._latest = {
                "configured": True,
                "provider": "OSRM",
                "synced_at_utc": "2026-12-25T16:00:00Z",
                "routes": [
                    {"id": "school", "name": "School", "duration_min": 7, "distance_mi": 3.1, "traffic": "typical", "live_traffic": False},
                    {"id": "office", "name": "Office", "duration_min": 13, "distance_mi": 6.4, "traffic": "typical", "live_traffic": False},
                ],
            }

            async def fake_osrm(client, origin, dest):
                if dest["id"] == "school":
                    raise RuntimeError("transient timeout")
                return {"id": "office", "name": "Office", "duration_min": 15, "distance_mi": 6.4, "traffic": "typical", "live_traffic": False}

            with patch.object(svc, "_fetch_osrm_route", side_effect=fake_osrm):
                out = asyncio.run(svc.refresh())

            by_id = {r["id"]: r for r in out["routes"]}
            self.assertEqual(by_id["school"]["duration_min"], 7)  # preserved from cache
            self.assertEqual(by_id["office"]["duration_min"], 15)  # updated

            with patch.object(svc, "_fetch_osrm_route", side_effect=RuntimeError("network down")):
                out = asyncio.run(svc.refresh(force_live=False, source="auto"))
            self.assertEqual([r["duration_min"] for r in out["routes"]], [7, 15])  # every route failed: all kept

    def test_commute_tomtom_live_traffic_parsing(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            commute_yaml = Path(td) / "commute.yaml"
            commute_yaml.write_text(
                "origin:\n  lat: 37.77\n  lon: -122.42\n"
                "destinations:\n"
                "  - id: office\n    name: Office\n    lat: 37.79\n    lon: -122.40\n",
                encoding="utf-8",
            )
            cfg = Settings(cache_dir=td, commute_file=str(commute_yaml), tomtom_api_key="test-key")
            svc = CommuteService(cfg)

            class FakeResp:
                def raise_for_status(self):
                    pass

                def json(self):
                    return {
                        "routes": [
                            {
                                "summary": {
                                    "lengthInMeters": 12070,
                                    "travelTimeInSeconds": 1260,
                                    "trafficDelayInSeconds": 360,
                                    "noTrafficTravelTimeInSeconds": 900,
                                }
                            }
                        ]
                    }

            async def fake_get(self_client, url, params=None):
                self.assertIn("api.tomtom.com/routing/1/calculateRoute", url)
                self.assertEqual(params.get("traffic"), "true")
                return FakeResp()

            with patch("httpx.AsyncClient.get", new=fake_get):
                out = asyncio.run(svc.refresh())

            self.assertEqual(out["provider"], "TomTom Live Traffic")
            r0 = out["routes"][0]
            self.assertTrue(r0["live_traffic"])
            self.assertEqual(r0["duration_min"], 21)
            self.assertEqual(r0["traffic"], "heavy")
            self.assertEqual(r0["traffic_delay_min"], 6)

    def test_commute_live_traffic_schedule_and_us_holidays(self) -> None:
        tz = ZoneInfo("America/Los_Angeles")
        with tempfile.TemporaryDirectory() as td:
            svc = CommuteService(Settings(cache_dir=td, timezone="America/Los_Angeles"))

            commute_dest = {"id": "office", "live_traffic_schedule": {"weekdays": "07:00-10:00", "exclude_days": ["fri"]}}
            school_dest = {"id": "school", "live_traffic_schedule": {"weekdays": "07:00-10:00"}}
            shop_dest = {
                "id": "shop",
                "live_traffic_schedule": {
                    "weekdays": "14:30-20:30",
                    "weekends_holidays": "08:30-20:30",
                },
            }

            # Weekday (Tue Dec 29, 2026) 8:30 AM -> commute & school live, shop non-live
            tue_am = datetime(2026, 12, 29, 8, 30, tzinfo=tz)
            self.assertTrue(svc.should_use_live_traffic(commute_dest, tue_am))
            self.assertTrue(svc.should_use_live_traffic(school_dest, tue_am))
            self.assertFalse(svc.should_use_live_traffic(shop_dest, tue_am))

            # Regular Friday (Fri Dec 18, 2026) 8:30 AM -> office excluded, school still live
            fri_am = datetime(2026, 12, 18, 8, 30, tzinfo=tz)
            self.assertFalse(svc.should_use_live_traffic(commute_dest, fri_am))
            self.assertTrue(svc.should_use_live_traffic(school_dest, fri_am))

            # Weekday (Tue Dec 29, 2026) 3:00 PM -> commute non-live, shop live
            tue_pm = datetime(2026, 12, 29, 15, 0, tzinfo=tz)
            self.assertFalse(svc.should_use_live_traffic(commute_dest, tue_pm))
            self.assertTrue(svc.should_use_live_traffic(shop_dest, tue_pm))

            # US Holiday (Fri Dec 25, 2026) 9:00 AM -> commute non-live, shop live
            xmas_am = datetime(2026, 12, 25, 9, 0, tzinfo=tz)
            self.assertFalse(svc.should_use_live_traffic(commute_dest, xmas_am))
            self.assertTrue(svc.should_use_live_traffic(shop_dest, xmas_am))

            # Weekend (Sat Dec 26, 2026) 8:00 AM -> both non-live; 9:00 AM -> shop live
            sat_early = datetime(2026, 12, 26, 8, 0, tzinfo=tz)
            sat_open = datetime(2026, 12, 26, 9, 0, tzinfo=tz)
            self.assertFalse(svc.should_use_live_traffic(commute_dest, sat_early))
            self.assertFalse(svc.should_use_live_traffic(shop_dest, sat_early))
            self.assertFalse(svc.should_use_live_traffic(commute_dest, sat_open))
            self.assertTrue(svc.should_use_live_traffic(shop_dest, sat_open))

            # Active window extends through 8:30 PM
            self.assertTrue(svc.is_in_active_window(datetime(2026, 12, 26, 20, 30, tzinfo=tz)))
            self.assertFalse(svc.is_in_active_window(datetime(2026, 12, 26, 20, 31, tzinfo=tz)))

            # Manual refresh (force_live=True) pulls TomTom even outside schedule
            commute_yaml = Path(td) / "commute.yaml"
            commute_yaml.write_text(
                "origin:\n  lat: 37.77\n  lon: -122.42\n"
                "destinations:\n"
                "  - id: office\n    name: Office\n    lat: 37.79\n    lon: -122.40\n"
                "    live_traffic_schedule:\n      weekdays: '07:00-07:01'\n",
                encoding="utf-8",
            )
            svc_tt = CommuteService(Settings(cache_dir=td, commute_file=str(commute_yaml), tomtom_api_key="k"))

            class FakeTT:
                def raise_for_status(self):
                    pass

                def json(self):
                    return {"routes": [{"summary": {"lengthInMeters": 8000, "travelTimeInSeconds": 720, "trafficDelayInSeconds": 60, "noTrafficTravelTimeInSeconds": 660}}]}

            called_urls = []

            async def fake_get(self_client, url, params=None):
                called_urls.append(url)
                return FakeTT()

            with patch("httpx.AsyncClient.get", new=fake_get):
                out = asyncio.run(svc_tt.refresh(force_live=True, source="manual"))

            self.assertTrue(any("api.tomtom.com" in u for u in called_urls))
            self.assertTrue(out["routes"][0]["live_traffic"])

            # Manual refresh 60s cooldown prevents double-tap TomTom bursts
            called_urls.clear()
            with patch("httpx.AsyncClient.get", new=fake_get):
                out2 = asyncio.run(svc_tt.refresh(force_live=True, source="manual", manual_cooldown_seconds=60))
            self.assertEqual(called_urls, [])
            self.assertEqual(out2["routes"][0]["duration_min"], out["routes"][0]["duration_min"])

            # Tab refresh respects 15-min TTL (0 calls when fresh)
            called_urls.clear()
            with patch("httpx.AsyncClient.get", new=fake_get):
                asyncio.run(svc_tt.refresh(force_live=False, source="tab", tab_ttl_seconds=900))
            self.assertEqual(called_urls, [])

            # Static OSRM baseline is cached across refreshes (0 OSRM calls on 2nd non-live refresh)
            svc_osrm = CommuteService(Settings(cache_dir=td, commute_file=str(commute_yaml), tomtom_api_key=""))
            svc_osrm._osrm_cache = {}
            osrm_calls = []

            class FakeOSRM:
                def raise_for_status(self):
                    pass

                def json(self):
                    return {"routes": [{"duration": 600, "distance": 5000}]}

            async def fake_osrm_get(self_client, url, params=None):
                osrm_calls.append(url)
                return FakeOSRM()

            with patch("httpx.AsyncClient.get", new=fake_osrm_get):
                r1 = asyncio.run(svc_osrm.refresh(force_live=False, source="auto"))
                r2 = asyncio.run(svc_osrm.refresh(force_live=False, source="auto"))
            self.assertEqual(len(osrm_calls), 1)
            self.assertEqual(r1["routes"][0]["duration_min"], 10)
            self.assertEqual(r2["routes"][0]["duration_min"], 10)

    def test_weather_outage_keeps_the_second_city_and_air_quality(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            cfg = Settings(cache_dir=td)
            svc = WeatherService(cfg)
            svc._latest = {
                "aqi": {"us_aqi": 26, "category": "Good", "pm2_5": 7.3, "pm10": 7.7, "ozone": 39.0},
                "secondary_city": {"location": "London", "us_aqi": 32, "units": "°C"},
            }

            primary_json = {
                "current": {"temperature_2m": 55, "apparent_temperature": 53, "relative_humidity_2m": 70, "weather_code": 2, "wind_speed_10m": 6, "wind_direction_10m": 180, "wind_gusts_10m": 12},
                "hourly": {"time": ["2026-12-25T10:00", "2026-12-25T11:00"], "temperature_2m": [55, 57], "weather_code": [2, 2], "precipitation_probability": [10, 20], "uv_index": [1.5, 2.5], "wind_speed_10m": [6.4, 11.8]},
                "daily": {"time": ["2026-12-25"], "weather_code": [2], "temperature_2m_max": [60], "temperature_2m_min": [48], "precipitation_probability_max": [20], "uv_index_max": [3.0], "wind_speed_10m_max": [10], "wind_gusts_10m_max": [20], "sunrise": ["2026-12-25T07:19"], "sunset": ["2026-12-25T16:56"]},
            }

            class FakeResp:
                def __init__(self, status_code, payload):
                    self.status_code = status_code
                    self._payload = payload

                def raise_for_status(self):
                    if self.status_code >= 400:
                        raise RuntimeError("HTTP error")

                def json(self):
                    return self._payload

            async def fake_get(self_client, url, params=None):
                if "air-quality" in url or (params and params.get("timezone") == cfg.secondary_city_timezone):
                    return FakeResp(503, {})
                return FakeResp(200, primary_json)

            with patch("httpx.AsyncClient.get", new=fake_get):
                out = asyncio.run(svc.refresh())

            self.assertEqual(out["aqi"]["us_aqi"], 26)
            self.assertEqual(out["secondary_city"]["us_aqi"], 32)
            self.assertTrue(out["hourly_uv_temp"])
            self.assertEqual(out["hourly_uv_temp"][0]["icon"], "sun-cloud")
            self.assertEqual(out["hourly_uv_temp"][0]["weather_code"], 2)
            self.assertEqual(out["hourly_uv_temp"][0]["label"], "Partly Cloudy")
            self.assertEqual(out["hourly_uv_temp"][0]["wind"], 6.4)
            self.assertEqual(out["hourly_uv_temp"][1]["wind"], 11.8)


if __name__ == "__main__":
    unittest.main()
