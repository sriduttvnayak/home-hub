"""Regression tests: commute address edits/fallbacks, multi-day events, SIM vs real pond data, poll gating, night map."""
from __future__ import annotations

import asyncio
import json
import shutil
import subprocess
import sys
import tempfile
import types
import unittest
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import AsyncMock, patch
from zoneinfo import ZoneInfo

import httpx

REPO_ROOT = Path(__file__).resolve().parents[1]
HUB_DIR = REPO_ROOT / "hub"
if str(HUB_DIR) not in sys.path:
    sys.path.insert(0, str(HUB_DIR))

from app import commute_service, main
from app.calendar_service import CalendarService, _parse_ics_bytes
from app.commute_service import CommuteService
from app.config import CalendarSource, Settings
from app.db import HubDatabase

_RealAsyncClient = httpx.AsyncClient


def _utc(minutes_ago: float) -> str:
    return (datetime.now(timezone.utc) - timedelta(minutes=minutes_ago)).strftime("%Y-%m-%dT%H:%M:%SZ")


class TestCommuteAddressAndFallback(unittest.TestCase):
    def setUp(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)
        self._write(dest_lat=37.1)
        self.down: set = set()
        self.hosts: list = []

    def _write(self, dest_lat: float) -> None:
        (self.dir / "commute.yaml").write_text(
            "origin: {lat: 37.0, lon: -122.0}\n"
            f"destinations:\n  - {{id: office, name: Office, lat: {dest_lat}, lon: -122.1}}\n",
            encoding="utf-8",
        )

    def _svc(self, tomtom: str = "", google: str = "") -> CommuteService:
        return CommuteService(
            Settings(_env_file=None, cache_dir=str(self.dir), commute_file=str(self.dir / "commute.yaml"),
                     tomtom_api_key=tomtom, google_maps_api_key=google)
        )

    def _refresh(self, svc: CommuteService, **kw) -> dict:
        """OSRM answers 10 min for the original address and 100 min for any other."""
        def handler(req: httpx.Request) -> httpx.Response:
            self.hosts.append(req.url.host)
            if any(name in req.url.host for name in self.down):
                raise httpx.ConnectTimeout("timed out")
            if "googleapis" in req.url.host:
                elem = {"status": "OK", "duration": {"value": 1200}, "distance": {"value": 1000}}
                return httpx.Response(200, json={"rows": [{"elements": [elem]}]})
            secs = 600 if ",37.1" in str(req.url) else 6000
            return httpx.Response(200, json={"routes": [{"duration": secs, "distance": 1000}]})

        with patch.object(
            commute_service.httpx, "AsyncClient",
            lambda **k: _RealAsyncClient(transport=httpx.MockTransport(handler)),
        ):
            return asyncio.run(svc.refresh(**kw))

    def test_edited_address_updates_on_next_tab_view_even_after_restart(self) -> None:
        self.assertEqual(self._refresh(self._svc())["routes"][0]["duration_min"], 10)
        self._write(dest_lat=38.0)
        out = self._refresh(self._svc(), source="tab")  # still inside the 15 min TTL and 7 day OSRM cache
        self.assertEqual(out["routes"][0]["duration_min"], 100)

    def test_failed_fetch_never_shows_the_old_address_time(self) -> None:
        svc = self._svc()
        self._refresh(svc)
        self._write(dest_lat=38.0)
        self.down = {"osrm"}
        self.assertIsNone(self._refresh(svc)["routes"][0]["duration_min"])

    def test_unchanged_address_still_uses_caches(self) -> None:
        self._refresh(self._svc())
        self.hosts.clear()
        svc = self._svc()
        self._refresh(svc, source="tab")
        out = self._refresh(svc)
        self.assertEqual(self.hosts, [])
        self.assertEqual(out["routes"][0]["duration_min"], 10)
        self.assertNotIn("route_keys", svc.get_cached())

    def test_tomtom_timeout_falls_back_to_google_then_osrm(self) -> None:
        self.down = {"tomtom"}
        out = self._refresh(self._svc("TT", "GG"), force_live=True)
        self.assertEqual(out["routes"][0]["duration_min"], 20)
        self.assertEqual(out["provider"], "Google Live Traffic")
        self.assertEqual(out["last_api_error"], "TomTom unreachable")

        self.down = {"tomtom", "googleapis"}
        out = self._refresh(self._svc("TT", "GG"), force_live=True)
        self.assertEqual(out["routes"][0]["duration_min"], 10)
        self.assertEqual(out["provider"], "OSRM")


class TestMultiDayEvents(unittest.TestCase):
    TZ = ZoneInfo("America/Los_Angeles")

    def _days(self, start: str, end: str, window_first: date = date(2026, 7, 1)) -> list:
        ics = (
            "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:t\r\nBEGIN:VEVENT\r\nUID:t\r\n"
            f"DTSTART;TZID=America/Los_Angeles:{start}\r\nDTEND;TZID=America/Los_Angeles:{end}\r\n"
            "SUMMARY:Trip\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n"
        ).encode()
        w_start = datetime(window_first.year, window_first.month, window_first.day, tzinfo=self.TZ)
        evs = _parse_ics_bytes(
            ics, CalendarSource(id="a", name="A", owner="A"), w_start, w_start + timedelta(days=15), self.TZ
        )
        return [(e["date"][-2:], e["start_iso"][11:16], e["end_iso"][11:16], e["all_day"]) for e in evs]

    def test_trip_appears_on_every_day(self) -> None:
        self.assertEqual(
            self._days("20260710T170000", "20260712T100000"),
            [("10", "17:00", "00:00", False), ("11", "00:00", "23:59", True), ("12", "00:00", "10:00", False)],
        )

    def test_trip_already_underway_shows_remaining_days_only(self) -> None:
        days = self._days("20260628T170000", "20260702T100000")
        self.assertEqual([d[0] for d in days], ["01", "02"])

    def test_trip_ending_at_midnight_does_not_touch_that_day(self) -> None:
        self.assertEqual([d[0] for d in self._days("20260710T170000", "20260712T000000")], ["10", "11"])

    def test_overnight_event_stays_a_single_card(self) -> None:
        self.assertEqual(self._days("20260710T230000", "20260711T070000"), [("10", "23:00", "07:00", False)])


class TestPondRealVersusSim(unittest.TestCase):
    def setUp(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.db = HubDatabase(str(Path(tmp.name) / "p.db"))

    def _sim(self) -> None:
        self.db.insert_telemetry(
            {"ts_utc": _utc(1), "sim_mode": True, "metrics": {"ph": 5.85}, "alert_state": "CRITICAL"}
        )
        self.db.insert_health({"ts_utc": _utc(1), "sim_mode": True, "status": "safe_mode"})

    def test_sim_never_hides_real_hardware(self) -> None:
        self.db.insert_telemetry({"ts_utc": _utc(3), "metrics": {"ph": 7.1}})
        self.db.insert_health({"ts_utc": _utc(3), "status": "online"})
        self._sim()
        state = self.db.get_latest_pond_state()
        self.assertFalse(state["sim_mode"])
        self.assertEqual(state["effective_status"], "online")
        self.assertEqual(state["telemetry"]["metrics"]["ph"], 7.1)
        self.assertEqual(state["samples_24h"], 1)
        self.assertEqual([p["ph"] for p in self.db.get_pond_history()], [7.1])
        self.assertEqual(len(self.db.get_pond_history(include_sim=True)), 2)

    def test_sim_still_works_without_hardware(self) -> None:
        self._sim()
        state = self.db.get_latest_pond_state()
        self.assertTrue(state["sim_mode"])
        self.assertEqual(state["effective_status"], "safe_mode")
        self.assertEqual(len(self.db.get_pond_history()), 1)

    def test_last_will_with_connect_time_timestamp_marks_offline(self) -> None:
        self.db.insert_health({"ts_utc": _utc(60), "status": "online"})
        self.db.insert_health({"ts_utc": _utc(1), "status": "online"})
        self.db.insert_health({"ts_utc": _utc(60), "status": "offline"})
        self.assertEqual(self.db.get_latest_pond_state()["effective_status"], "offline")
        self.db.insert_health({"ts_utc": _utc(0), "status": "online"})
        self.assertEqual(self.db.get_latest_pond_state()["effective_status"], "online")


class TestPollGating(unittest.TestCase):
    def _run_loop(self, name: str, service, gates: list) -> tuple:
        """Run a loop once per entry in `gates` (is polling allowed?); return (refresh count, sleeps)."""
        sleeps: list = []

        async def sleep(seconds: float) -> None:
            sleeps.append(seconds)
            if len(sleeps) == len(gates):
                raise asyncio.CancelledError

        async def run() -> None:
            with patch.object(main, f"{name}_service", service), \
                    patch.object(main.ws_manager, "broadcast", AsyncMock()), \
                    patch.object(main.ws_manager, "has_clients", side_effect=lambda: gates[len(sleeps)]), \
                    patch.object(main, "_is_night_quiet_hours", return_value=False), \
                    patch.object(main, "asyncio", types.SimpleNamespace(sleep=sleep)):
                try:
                    await getattr(main, f"_{name}_loop")()
                except asyncio.CancelledError:
                    pass

        asyncio.run(run())
        return service.refresh.await_count, sleeps

    @staticmethod
    def _service(cached: dict):
        return types.SimpleNamespace(get_cached=lambda: cached, refresh=AsyncMock(return_value=cached))

    def test_skipped_poll_retries_soon_after_dashboard_connects(self) -> None:
        for name, cached in (
            ("weather", {"synced_at_utc": "x"}),
            ("calendar", {"synced_at_utc": "x"}),
            ("winix", {"synced_at_utc": "x"}),
            ("stocks", {"synced_at_utc": "x"}),
            ("wyze", {"configured": True, "auth_expired": False, "is_on": True}),
        ):
            with self.subTest(name):
                svc = self._service(cached)
                if name == "wyze":
                    with patch.object(main, "_wyze_loop", main._plug_loop, create=True):
                        count, sleeps = self._run_loop(name, svc, [False, True])
                else:
                    count, sleeps = self._run_loop(name, svc, [False, True])
                self.assertEqual(count, 1)
                self.assertLessEqual(sleeps[0], 30)  # skipped: look again soon
                self.assertGreaterEqual(sleeps[1], 180)  # polled: full interval, so API budget is unchanged

    def test_demo_calendar_does_not_block_first_real_sync(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            demo = CalendarService(
                Settings(_env_file=None, cache_dir=td, calendars_file=f"{td}/none.yaml")
            ).get_cached()
        self.assertTrue(demo["demo_mode"])
        self.assertEqual(self._run_loop("calendar", self._service(demo), [False])[0], 1)


_NODE_HARNESS = """
const els = {};
const mkEl = () => {
  const cls = new Set();
  return new Proxy({
    classList: {
      add: (c) => cls.add(c), remove: (c) => cls.delete(c), contains: (c) => cls.has(c),
      toggle: (c, on) => ((on ?? !cls.has(c)) ? cls.add(c) : cls.delete(c)),
    },
    addEventListener() {}, setAttribute() {}, appendChild() {}, querySelector: () => mkEl(),
    getBoundingClientRect: () => ({ width: 600, height: 160 }), style: {}, dataset: {},
  }, {});
};
globalThis.document = {
  getElementById: (id) => (els[id] ??= mkEl()), querySelectorAll: () => [], createElement: mkEl,
};
const hourly = [];
globalThis.setInterval = (fn, ms) => { if (ms === 3600000) hourly.push(fn); return 0; };
globalThis.setTimeout = () => 0;
globalThis.requestAnimationFrame = () => 0;
globalThis.window = { location: { protocol: "http:", host: "hub" }, addEventListener() {} };
globalThis.sessionStorage = { getItem: () => null, setItem() {} };
globalThis.fetch = () => Promise.reject(new Error("offline"));
globalThis.WebSocket = class {};
let clock;
const RealDate = Date;
globalThis.Date = class extends RealDate {
  constructor(...a) { a.length ? super(...a) : super(clock); }
  static now() { return clock; }
};
const at = (day, h, m) => { clock = new RealDate(2026, 6, day, h, m).getTime(); };
at(10, 21, 0);
await import("./app.js"); // same entry point as index.html
const { tickClock, switchTab, state } = await import("./core.js");
const map = () => (String(els["windy-iframe"].src).includes("windy.com") ? "loaded" : "blank");
const out = {};
switchTab("around"); tickClock(); out.evening = map();
at(10, 22, 0); tickClock(); out.nightStart = map();
at(10, 23, 30); hourly.forEach((f) => f()); out.nightHourly = map();
state.nightPeekUntil = clock + 15000; tickClock(); out.nightPeek = map();
state.nightPeekUntil = 0;
at(11, 6, 0); tickClock(); out.morning = map();
switchTab("family"); tickClock(); out.otherTab = map();
console.log(JSON.stringify(out));
process.exit(0);
"""


class TestNightWindyMap(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_map_stays_unloaded_at_night_and_returns_in_the_morning(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            for f in (HUB_DIR / "app/static/js").glob("*.js"):
                shutil.copy(f, td)
            (Path(td) / "package.json").write_text('{"type": "module"}', encoding="utf-8")
            (Path(td) / "harness.js").write_text(_NODE_HARNESS, encoding="utf-8")
            res = subprocess.run(["node", "harness.js"], cwd=td, capture_output=True, text=True, timeout=30)
        self.assertEqual(res.returncode, 0, res.stderr)
        self.assertEqual(
            json.loads(res.stdout.strip().splitlines()[-1]),
            {"evening": "loaded", "nightStart": "blank", "nightHourly": "blank", "nightPeek": "blank",
             "morning": "loaded", "otherTab": "blank"},
        )


if __name__ == "__main__":
    unittest.main()
