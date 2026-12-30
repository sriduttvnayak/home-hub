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
from unittest.mock import AsyncMock, MagicMock, patch
from zoneinfo import ZoneInfo

import httpx

REPO_ROOT = Path(__file__).resolve().parents[1]
HUB_DIR = REPO_ROOT / "hub"
if str(HUB_DIR) not in sys.path:
    sys.path.insert(0, str(HUB_DIR))

from app import commute_service, main, weather_service, winix_service
from app.calendar_service import CalendarService, _parse_ics_bytes
from app.commute_service import CommuteService
from app.config import CalendarSource, Settings
from app.db import HubDatabase
from app.stocks_service import StocksService
from app.winix_service import WinixService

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

    def test_trips_and_overnight_events_land_on_the_right_days(self) -> None:
        self.assertEqual(
            self._days("20260710T170000", "20260712T100000"),
            [("10", "17:00", "00:00", False), ("11", "00:00", "23:59", True), ("12", "00:00", "10:00", False)],
        )

        days = self._days("20260628T170000", "20260702T100000")
        self.assertEqual([d[0] for d in days], ["01", "02"])

        self.assertEqual([d[0] for d in self._days("20260710T170000", "20260712T000000")], ["10", "11"])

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

    def test_sim_shows_alone_but_never_hides_real_hardware(self) -> None:
        self._sim()
        state = self.db.get_latest_pond_state()
        self.assertTrue(state["sim_mode"])
        self.assertEqual(state["effective_status"], "safe_mode")
        self.assertEqual(len(self.db.get_pond_history()), 1)

        self.db.insert_telemetry({"ts_utc": _utc(3), "metrics": {"ph": 7.1}})
        self.db.insert_health({"ts_utc": _utc(3), "status": "online"})
        self._sim()
        state = self.db.get_latest_pond_state()
        self.assertFalse(state["sim_mode"])
        self.assertEqual(state["effective_status"], "online")
        self.assertEqual(state["telemetry"]["metrics"]["ph"], 7.1)
        self.assertEqual(state["samples_24h"], 1)
        self.assertEqual([p["ph"] for p in self.db.get_pond_history()], [7.1])
        self.assertEqual(len(self.db.get_pond_history(include_sim=True)), 3)

    def test_last_will_with_connect_time_timestamp_marks_offline(self) -> None:
        self.db.insert_health({"ts_utc": _utc(60), "status": "online"})
        self.assertEqual(self.db.get_latest_pond_state()["effective_status"], "stale")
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
        return types.SimpleNamespace(
            get_cached=lambda: cached, refresh=AsyncMock(return_value=cached), needs_refresh=lambda: True
        )

    def test_closed_market_skips_fetching(self) -> None:
        svc = self._service({"synced_at_utc": "x"})
        svc.needs_refresh = lambda: False
        count, sleeps = self._run_loop("stocks", svc, [True, True])
        self.assertEqual(count, 0)
        self.assertEqual(sleeps, [main.settings.stocks_refresh_seconds, main.settings.stocks_refresh_seconds])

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


_NODE_SETUP = """
const els = {};
const mkEl = () => {
  const cls = new Set();
  return new Proxy({
    classList: {
      add: (c) => cls.add(c), remove: (c) => cls.delete(c), contains: (c) => cls.has(c),
      toggle: (c, on) => ((on ?? !cls.has(c)) ? cls.add(c) : cls.delete(c)),
    },
    addEventListener() {}, setAttribute() {}, appendChild() {}, querySelector: () => mkEl(),
    getBoundingClientRect: () => ({ width: 600, height: 160 }), style: {}, dataset: {}, children: [],
  }, {});
};
globalThis.document = {
  getElementById: (id) => (els[id] ??= mkEl()), querySelectorAll: () => [], createElement: mkEl,
};
const timers = {};
globalThis.setInterval = (fn, ms) => { (timers[ms] ??= []).push(fn); return 0; };
const fire = (ms) => timers[ms].forEach((f) => f());
globalThis.setTimeout = () => 0;
globalThis.requestAnimationFrame = () => 0;
const onWindow = {};
globalThis.window = { location: { protocol: "http:", host: "hub" }, addEventListener(type, fn) { onWindow[type] = fn; } };
globalThis.sessionStorage = { getItem: () => null, setItem() {} };
const calls = [];
globalThis.fetch = (url) => { calls.push(url); return Promise.reject(new Error("offline")); };
const sent = [];
let socket;
globalThis.WebSocket = class { constructor() { socket = this; this.readyState = 1; } send(m) { sent.push(m); } };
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
const out = {};
"""

_NODE_MAP = """
const map = () => (String(els["windy-iframe"].src).includes("windy.com") ? "loaded" : "blank");
state.weather = { wind_units: "mph", hourly_gusts_48h: [{ time: "2026-07-11T12:00", gust: 28 }] };
switchTab("around"); tickClock(); out.evening = map();
at(10, 22, 0); tickClock(); out.nightStart = map();
at(10, 23, 30); fire(3600000); out.nightHourly = map();
state.nightPeekUntil = clock + 15000; tickClock(); out.nightPeek = map();
state.nightPeekUntil = 0;
at(11, 6, 0); tickClock(); out.morning = map();
switchTab("family"); tickClock(); out.otherTab = map();
"""

_NODE_WINDY_GATE = """
const { isWindyMapNeeded } = await import("./around.js");
const { renderWeather } = await import("./family.js");
const status = () => ({
  map: String(els["windy-iframe"]?.src || "").includes("windy.com") ? "loaded" : "blank",
  hidden: els["around-map-card"].classList.contains("hidden"),
  collapsed: els["around-grid"].classList.contains("no-windy-map"),
});
const now = new RealDate(2026, 6, 10, 21, 0); // 2026-07-10T21:00
out.predicates = {
  empty: isWindyMapNeeded(null, now),
  pastOnly: isWindyMapNeeded({ wind_units: "mph", daily: [{ gust_max: 35 }], hourly_gusts_48h: [{ time: "2026-07-10T20:00", gust: 35 }, { time: "2026-07-10T21:00", gust: 14 }] }, now),
  at25: isWindyMapNeeded({ wind_units: "mph", current: { wind: 18, wind_gust: 25 }, hourly_gusts_48h: [{ time: "2026-07-10T22:00", gust: 25 }] }, now),
  within48h: isWindyMapNeeded({ wind_units: "mph", hourly_gusts_48h: [{ time: "2026-07-12T20:00", gust: 26 }] }, now),
  beyond48h: isWindyMapNeeded({ wind_units: "mph", hourly_gusts_48h: [{ time: "2026-07-12T21:00", gust: 40 }] }, now),
  currentOver: isWindyMapNeeded({ wind_units: "mph", current: { wind_gust: 28 }, hourly_gusts_48h: [{ time: "2026-07-10T21:00", gust: 18 }] }, now),
  kmhUnder: isWindyMapNeeded({ wind_units: "km/h", hourly_gusts_48h: [{ time: "2026-07-11T10:00", gust: 40 }] }, now),
  kmhOver: isWindyMapNeeded({ wind_units: "km/h", hourly_gusts_48h: [{ time: "2026-07-11T10:00", gust: 41 }] }, now),
};
at(10, 14, 0);
switchTab("around"); tickClock(); out.noWeather = status();
renderWeather({ wind_units: "mph", current: { wind: 12, wind_gust: 18 }, hourly_gusts_48h: [{ time: "2026-07-10T13:00", gust: 34 }, { time: "2026-07-10T14:00", gust: 20 }, { time: "2026-07-12T14:00", gust: 32 }] });
out.pastAndBeyond = status();
renderWeather({ wind_units: "mph", current: { wind: 12, wind_gust: 18 }, hourly_gusts_48h: [{ time: "2026-07-10T14:00", gust: 28 }, { time: "2026-07-10T15:00", gust: 15 }] });
out.gustyNow = status();
at(10, 15, 0); tickClock();
out.afterGustPassed = status();
"""

_NODE_HOUSE_ANIMATE = """
(await import("node:fs")).writeFileSync("house3d.js", `export const createHouse = () => {
  globalThis.animLog = globalThis.animLog || [];
  return {
    show() {},
    setAnimated(on) { globalThis.animLog.push(on); },
    dispose() { globalThis.animLog.push("dispose"); },
  };
};`);
const { toggleHouseAnimate } = await import("./devices.js");
const settle = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); };
state.devices = { house: { rooms: [], pet: "Dog", pond: { at: [0, 0] } }, devices: [] };
out.initial = state.houseAnimate;
switchTab("robops"); tickClock(); await settle();
out.afterOpen = { state: state.houseAnimate, log: [...(globalThis.animLog || [])] };
toggleHouseAnimate();
out.toggledOn = { state: state.houseAnimate, text: els["house-animate"].textContent, active: els["house-animate"].classList.contains("active"), log: [...globalThis.animLog] };
toggleHouseAnimate();
out.toggledOff = { state: state.houseAnimate, text: els["house-animate"].textContent, active: els["house-animate"].classList.contains("active"), log: [...globalThis.animLog] };
toggleHouseAnimate();
switchTab("family"); tickClock(); await settle();
out.afterLeave = { state: state.houseAnimate, text: els["house-animate"].textContent, active: els["house-animate"].classList.contains("active"), log: [...globalThis.animLog] };
"""

_NODE_HOUSE = """
(await import("node:fs")).writeFileSync("house3d.js", `export const createHouse = () => {
  globalThis.open = (globalThis.open || 0) + 1;
  return { show() {}, dispose() { globalThis.open -= 1; } };
};`); // counts the 3D views that are drawing
await import("./house3d.js");
const drawing = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); return globalThis.open || 0; };
state.devices = { house: { rooms: [] }, devices: [] };
switchTab("robops"); tickClock(); out.evening = await drawing();
at(10, 22, 0); tickClock(); out.night = await drawing();
switchTab("robops"); out.nightUpdate = await drawing();
at(11, 6, 0); tickClock(); out.morning = await drawing();
"""

_NODE_SCREEN = """
tickClock(); socket.onopen();
state.nightManual = true; tickClock(); tickClock(); // the Night button, at 9 PM
socket.onopen(); // the hub restarted meanwhile
state.nightManual = false; tickClock();
out.sent = sent;
"""

_NODE_THERMOSTAT = """
const { thermostatText, buildTempBar, buildHumidityDrop } = await import("./ops.js");
const t = { temp_f: 69, operation: "off", mode: "heat", heat_to_f: 68, cool_to_f: null };
const text = (over, data) => thermostatText({ thermostat: { ...t, ...over }, error: null, ...data });
out.text = [text(), text({ operation: "heating" }), text({ operation: "cooling", cool_to_f: 76 }), text({ cool_to_f: 76 }), text({ mode: "off" }),
  text({}, { error: "x" }), text({}, { error: "x", login_rejected: true }), thermostatText({ thermostat: null })];
const count = (svg) => ["bar-mark", "bar-icon", "NaN", "undefined"].map((c) => svg.split(c).length - 1);
const bars = [buildTempBar(t, false), buildTempBar({ ...t, operation: "heating", cool_to_f: 76 }, false), buildTempBar({ ...t, temp_f: 120 }, true), buildTempBar(null, true)];
out.bars = bars.map(count);
out.levels = bars.map((b) => b.match(/bar-level" style="width:(\\d+)%/)[1]);
out.drops = [0, 59, 100].map((pct) => Number(buildHumidityDrop(pct).match(/M0 ([\\d.]+)q/)[1]));
"""

_NODE_IDLE_RETURN = """
const { showOpsSection } = await import("./devices.js");
const { setFamilyView } = await import("./core.js");
const page = () => [state.activeTab, state.familyView, state.calMode].join(" ");
const after = (minutes) => { for (let i = 0; i < minutes; i++) { clock += 60000; fire(60000); } return page(); };
const touch = () => onWindow.pointerdown();
touch(); switchTab("robops"); out.fourMinutes = after(4);
touch(); out.touchedAgain = after(4);
out.house = after(1);
for (const section of ["devices", "pond"]) { touch(); switchTab("robops"); showOpsSection(section); out[section] = after(5); }
touch(); switchTab("around"); out.around = after(5);
for (const view of ["tasks", "routines"]) { touch(); setFamilyView(view); out[view] = after(5); }
touch(); state.calMode = "today"; out.today = after(5);
touch(); switchTab("around"); state.nightManual = true; tickClock(); out.black = after(6);
"""

_NODE_HOUSE_UPDATES = """
const { layoutKey, labelOf } = await import("./house3d.js");
const house = { rooms: [{ id: "hall", rect: [0, 0, 5, 9] }] };
const lamp = { mac: "a", name: "Lamp", room: "hall", at: [1, 1], turn: 0, online: true, is_on: true, group: "plugs" }, phone = { mac: "b", name: "Phone", room: null, online: true };
const key = (...d) => layoutKey(house, d) === layoutKey(house, [lamp, phone]);
out.same = [key({ ...lamp, is_on: false }, phone), key(phone, { ...lamp, online: false }), key(lamp)];
out.redrawn = [key(phone), key({ ...lamp, at: [2, 1] }, phone)];
out.labels = [labelOf(lamp).text, labelOf({ ...lamp, is_on: false }).text, labelOf({ ...lamp, online: false }).text];
"""

_NODE_IDLE = """
state.stocks = { watchlist: Array.from({ length: 9 }, (_, i) => ({
  symbol: "T" + i, display: "T" + i, name: "T", price: 1, change: 0, change_pct: 0, sparkline: [],
})) };
const turned = () => { const before = state.stocksPage; fire(8000); return state.stocksPage !== before; };
const healthCalls = (minutes) => {
  const before = calls.filter((u) => u === "/api/health").length;
  for (let i = 0; i < minutes; i++) { clock += 60000; fire(60000); }
  return calls.filter((u) => u === "/api/health").length - before;
};
switchTab("family"); state.calMode = "today"; tickClock();
out.watchlistVisible = turned();
switchTab("robops"); out.watchlistOtherTab = turned();
switchTab("family"); out.healthAwake = healthCalls(20);
at(10, 23, 0); tickClock(); out.watchlistNight = turned();
out.healthNight = healthCalls(60);
at(11, 6, 0); tickClock(); out.healthMorning = healthCalls(1);
"""

_NODE_END = """
console.log(JSON.stringify(out));
process.exit(0);
"""


def _run_frontend(scenario: str) -> dict:
    """Run the real frontend modules in Node against a stub DOM and a fake clock."""
    with tempfile.TemporaryDirectory() as td:
        (Path(td) / "vendor").symlink_to(HUB_DIR / "app/static/vendor")
        td = f"{td}/js"
        Path(td).mkdir()
        for f in (HUB_DIR / "app/static/js").glob("*.js"):
            shutil.copy(f, td)
        (Path(td) / "package.json").write_text('{"type": "module"}', encoding="utf-8")
        (Path(td) / "harness.js").write_text(_NODE_SETUP + scenario + _NODE_END, encoding="utf-8")
        res = subprocess.run(["node", "harness.js"], cwd=td, capture_output=True, text=True, timeout=30)
    if res.returncode != 0:
        raise AssertionError(res.stderr)
    return json.loads(res.stdout.strip().splitlines()[-1])


@unittest.skipUnless(shutil.which("node"), "node not installed")
class TestNightHouse(unittest.TestCase):
    def test_house_is_not_drawn_behind_the_night_screen(self) -> None:
        self.assertEqual(_run_frontend(_NODE_HOUSE), {"evening": 1, "night": 0, "nightUpdate": 0, "morning": 1})

    def test_house_animations_default_off_toggle_and_reset_on_exit(self) -> None:
        self.assertEqual(
            _run_frontend(_NODE_HOUSE_ANIMATE),
            {
                "initial": False,
                "afterOpen": {"state": False, "log": [False]},
                "toggledOn": {"state": True, "text": "■ Stop", "active": True, "log": [False, True]},
                "toggledOff": {"state": False, "text": "▶ Animate", "active": False, "log": [False, True, False]},
                "afterLeave": {"state": False, "text": "▶ Animate", "active": False, "log": [False, True, False, True, "dispose"]},
            },
        )


class TestBlackScreen(unittest.TestCase):
    def test_only_a_lit_dashboard_counts(self) -> None:
        with patch.object(main, "_is_night_quiet_hours", return_value=False):
            manager, ipad, phone = main.ConnectionManager(), object(), object()
            with patch.object(main, "ws_manager", manager):
                seen = [main._should_poll_cloud(True)]
                manager._connections.add(ipad)
                seen.append(main._should_poll_cloud(True))
                manager.set_dark(ipad, True)
                seen.append(main._should_poll_cloud(True))
                manager._connections.add(phone)
                seen.append(main._should_poll_cloud(True))
                manager.disconnect(phone)
                manager.set_dark(ipad, False)
                seen.append(main._should_poll_cloud(True))
        self.assertEqual(seen, [False, True, False, True, True])

    def test_devices_are_read_once_and_then_only_for_a_lit_screen(self) -> None:
        class Stop(BaseException):
            pass

        loops = {"_winix_loop": "winix_service", "_dyson_loop": "dyson_service", "_shark_loop": "shark_service",
                 "_lennox_loop": "lennox_service", "_devices_loop": "devices_service", "_plug_loop": "wyze_service"}
        for loop, name in loops.items():
            reads, sleeps, gates = [], [], [False, False, True, False]

            async def refresh():
                reads.append(len(sleeps))
                return {}

            async def sleep(seconds):
                sleeps.append(seconds)
                if len(sleeps) == len(gates):
                    raise Stop

            service = MagicMock(refresh=refresh, mac="")
            service.get_cached.return_value = {"configured": True, "synced_at_utc": None, "auth_expired": False, "is_on": None}
            with self.subTest(loop), patch.object(main, name, service), patch.object(main.asyncio, "sleep", sleep), \
                    patch.object(main.ws_manager, "broadcast", AsyncMock()), \
                    patch.object(main, "_is_night_quiet_hours", return_value=False), \
                    patch.object(main.ws_manager, "has_clients", side_effect=lambda: gates[len(sleeps)]):
                with self.assertRaises(Stop):
                    asyncio.run(getattr(main, loop)())
                self.assertEqual(reads, [0, 2])

    def test_failed_first_thermostat_read_is_repeated_soon_but_only_once(self) -> None:
        class Stop(BaseException):
            pass

        failed, refused = {"error": "x", "login_rejected": False}, {"error": "x", "login_rejected": True}
        for answers, expected in (([failed] * 3, [30, 300, 300]), ([{"error": None}, failed, failed], [300] * 3), ([refused] * 3, [300] * 3)):
            sleeps = []

            async def sleep(seconds):
                sleeps.append(seconds)
                if len(sleeps) == 3:
                    raise Stop

            service = MagicMock(refresh=AsyncMock(side_effect=answers), mac="")
            service.get_cached.return_value = {"configured": True}
            with self.subTest(expected), patch.object(main, "lennox_service", service), patch.object(main.asyncio, "sleep", sleep), \
                    patch.object(main.settings, "lennox_refresh_seconds", 300), patch.object(main.ws_manager, "broadcast", AsyncMock()), \
                    patch.object(main, "_should_poll_cloud", return_value=True):
                with self.assertRaises(Stop):
                    asyncio.run(main._lennox_loop())
                self.assertEqual(sleeps, expected)

    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_page_reports_when_the_black_screen_comes_and_goes(self) -> None:
        self.assertEqual(_run_frontend(_NODE_SCREEN), {"sent": ["screen:on", "screen:off", "screen:off", "screen:on"]})

    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_device_updates_change_labels_without_drawing_the_house_again(self) -> None:
        self.assertEqual(_run_frontend(_NODE_HOUSE_UPDATES), {
            "same": [True, True, True], "redrawn": [False, False], "labels": ["Lamp · On", "Lamp · Off", "Lamp · Offline"]})


@unittest.skipUnless(shutil.which("node"), "node not installed")
class TestIdleReturn(unittest.TestCase):
    def test_every_page_goes_back_home_after_five_minutes_without_a_touch(self) -> None:
        home, ops = "family home 3day", "robops home 3day"
        self.assertEqual(_run_frontend(_NODE_IDLE_RETURN), {
            "fourMinutes": ops, "touchedAgain": ops, "house": home, "devices": home, "pond": home, "around": home,
            "tasks": home, "routines": home, "today": home, "black": home})


class TestThermostatPicture(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_text_bar_and_drop_for_each_state(self) -> None:
        self.assertEqual(_run_frontend(_NODE_THERMOSTAT), {
            "text": ["Set to 68°", "Heating to 68°", "Cooling to 76°", "Set to 68–76°", "Turned off", "Offline", "Sign in again", "--"],
            "bars": [[1, 0, 0, 0], [2, 1, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]],  # marks, flame or snowflake, bad values
            "levels": ["48", "48", "100", "0"], "drops": [39, 16.6, 1]})


class TestNightWindyMap(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_map_stays_unloaded_at_night_and_returns_in_the_morning(self) -> None:
        self.assertEqual(
            _run_frontend(_NODE_MAP),
            {"evening": "loaded", "nightStart": "blank", "nightHourly": "blank", "nightPeek": "blank",
             "morning": "loaded", "otherTab": "blank"},
        )

    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_windy_map_shows_only_when_gusts_exceed_25_mph_in_next_48h(self) -> None:
        hidden = {"map": "blank", "hidden": True, "collapsed": True}
        shown = {"map": "loaded", "hidden": False, "collapsed": False}
        self.assertEqual(
            _run_frontend(_NODE_WINDY_GATE),
            {
                "predicates": {
                    "empty": False,
                    "pastOnly": False,
                    "at25": False,
                    "within48h": True,
                    "beyond48h": False,
                    "currentOver": True,
                    "kmhUnder": False,
                    "kmhOver": True,
                },
                "noWeather": hidden,
                "pastAndBeyond": hidden,
                "gustyNow": shown,
                "afterGustPassed": hidden,
            },
        )

    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_hidden_watchlist_and_night_check_ins_are_trimmed(self) -> None:
        self.assertEqual(
            _run_frontend(_NODE_IDLE),
            {"watchlistVisible": True, "watchlistOtherTab": False, "healthAwake": 20,
             "watchlistNight": False, "healthNight": 6, "healthMorning": 1},
        )


class TestWeatherGaps(unittest.TestCase):
    def test_blank_forecast_values_do_not_break_either_city(self) -> None:
        def handler(req: httpx.Request) -> httpx.Response:
            if "air-quality" in req.url.host:
                return httpx.Response(200, json={"current": {"us_aqi": 42}})
            now = datetime.now(ZoneInfo(req.url.params["timezone"]))
            return httpx.Response(200, json={
                "current": {"temperature_2m": 60, "weather_code": None},
                "hourly": {"time": [(now + timedelta(hours=i)).strftime("%Y-%m-%dT%H:00") for i in range(20)],
                           "temperature_2m": [None] * 20, "weather_code": [None] * 20},
                "daily": {"time": ["2026-12-28"], "temperature_2m_max": [None], "temperature_2m_min": [41.6]},
            })

        with tempfile.TemporaryDirectory() as td, patch.object(
            weather_service.httpx, "AsyncClient",
            lambda **k: _RealAsyncClient(transport=httpx.MockTransport(handler)),
        ):
            out = asyncio.run(weather_service.WeatherService(
                Settings(_env_file=None, cache_dir=td, secondary_city_name="London")
            ).refresh())
        for city in (out, out["secondary_city"]):
            self.assertEqual((city["daily"][0]["high"], city["daily"][0]["low"]), (None, 42))
            self.assertEqual(len(city["hourly_uv_temp"]), 16)
        self.assertEqual([h["temp"] for h in out["hourly_steps"]], [None] * 5)
        self.assertEqual(out["aqi"]["category"], "Good")


class TestStocksOnlyWhileMarketMoves(unittest.TestCase):
    NY = ZoneInfo("America/New_York")

    def setUp(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.cfg = Settings(_env_file=None, cache_dir=tmp.name, stocks_file=f"{tmp.name}/stocks.yaml")

    def _synced(self, *when: int, failing: str = "") -> StocksService:
        """A service whose last sync happened at `when` (New York time)."""
        async def quote(_client, sym, disp, name):
            return None if sym == failing else {"symbol": sym, "display": disp, "name": name, "price": 1.0}

        svc = StocksService(self.cfg)
        with patch("app.stocks_service._fetch_one_quote", side_effect=quote):
            out = asyncio.run(svc.refresh())
        self.assertNotIn("_sync", out)
        stamp = datetime(*when, tzinfo=self.NY).astimezone(timezone.utc)
        svc._latest["synced_at_utc"] = stamp.strftime("%Y-%m-%dT%H:%M:%SZ")
        return svc

    def _needs(self, svc: StocksService, *when: int) -> bool:
        return svc.needs_refresh(datetime(*when, tzinfo=self.NY))

    def test_polls_through_the_session_and_once_after_the_close(self) -> None:
        svc = self._synced(2026, 12, 28, 9, 0)  # Monday, before the open
        self.assertFalse(self._needs(svc, 2026, 12, 28, 9, 29))
        self.assertTrue(self._needs(svc, 2026, 12, 28, 9, 30))
        self.assertTrue(self._needs(svc, 2026, 12, 28, 16, 19))
        self.assertTrue(self._needs(self._synced(2026, 12, 28, 16, 18), 2026, 12, 28, 16, 25))
        done = self._synced(2026, 12, 28, 16, 25)
        self.assertFalse(self._needs(done, 2026, 12, 28, 18, 0))
        self.assertFalse(self._needs(done, 2026, 12, 29, 8, 0))

    def test_weekend_holiday_and_missed_close(self) -> None:
        svc = self._synced(2026, 12, 24, 16, 25)  # Thursday; Friday is Christmas
        for day in (25, 26, 27):
            self.assertFalse(self._needs(svc, 2026, 12, day, 11, 0))
        self.assertTrue(self._needs(svc, 2026, 12, 28, 9, 30))

        self.assertTrue(self._needs(self._synced(2026, 12, 23, 12, 0), 2026, 12, 26, 11, 0))

    def test_failed_ticker_retries_every_half_hour(self) -> None:
        svc = self._synced(2026, 12, 26, 11, 0, failing="VTI")
        self.assertFalse(self._needs(svc, 2026, 12, 26, 11, 10))
        self.assertTrue(self._needs(svc, 2026, 12, 26, 11, 30))

    def test_no_cache_or_edited_tickers_fetch_even_when_closed(self) -> None:
        self.assertTrue(self._needs(StocksService(self.cfg), 2026, 12, 26, 11, 0))
        svc = self._synced(2026, 12, 26, 10, 0)
        svc._latest["synced_at_utc"] = None
        self.assertTrue(self._needs(svc, 2026, 12, 26, 11, 0))
        svc = self._synced(2026, 12, 26, 10, 0)
        Path(self.cfg.stocks_file).write_text("watchlist:\n  - {symbol: KO}\n", encoding="utf-8")
        self.assertTrue(self._needs(svc, 2026, 12, 26, 11, 0))


class TestWinixDeviceListReuse(unittest.TestCase):
    def setUp(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.sign_ins = 0
        self.status = 200
        self.clock = 100000.0
        self.svc = WinixService(
            Settings(_env_file=None, cache_dir=tmp.name, winix_username="u", winix_password="p")
        )

    def _refresh(self, **kw) -> dict:
        def discover(*_a) -> list:
            self.sign_ins += 1
            return [{"device_id": "d1", "mac": "m", "alias": "Bedroom", "model": "X", "filter_replace_date": None}]

        def handler(_req: httpx.Request) -> httpx.Response:
            attrs = {"A02": "1", "A21": "100"}
            return httpx.Response(self.status, json={"body": {"data": [{"attributes": attrs}]}})

        with patch.object(winix_service, "_discover_winix_devices_sync", side_effect=discover), \
                patch.object(winix_service, "time", types.SimpleNamespace(monotonic=lambda: self.clock)), \
                patch.object(winix_service.httpx, "AsyncClient",
                             lambda **k: _RealAsyncClient(transport=httpx.MockTransport(handler))):
            return asyncio.run(self.svc.refresh(**kw))

    def test_polls_reuse_the_device_list_for_a_day(self) -> None:
        for _ in range(5):
            self.assertEqual(self._refresh()["devices"][0]["power"], "on")
            self.clock += 900
        self.assertEqual(self.sign_ins, 1)
        self.clock += 24 * 3600
        self._refresh()
        self.assertEqual(self.sign_ins, 2)
        self._refresh(rediscover=True)  # the refresh button finds new devices
        self.assertEqual(self.sign_ins, 3)

    def test_unreachable_device_rechecks_the_list_hourly(self) -> None:
        self.status = 500
        for _ in range(4):
            self.assertIsNotNone(self._refresh()["error"])
            self.clock += 900
        self.assertEqual(self.sign_ins, 1)
        self._refresh()
        self.assertEqual(self.sign_ins, 2)


if __name__ == "__main__":
    unittest.main()
