"""Tests: the child's daily routine chart (storage, API, and the real browser module)."""
from __future__ import annotations

import json
import shutil
import sqlite3
import subprocess
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import AsyncMock, patch

from test_todos import _DOM, HUB_DIR

from app import main
from app.config import Settings
from app.db import HubDatabase
from app.routine_service import LOCK_S, ROUTINES, STEP_IDS, RoutineService


class RoutineCase(unittest.TestCase):
    def setUp(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = str(Path(tmp.name) / "hub.db")
        self.svc = self._service()

    def _service(self, pin: str = "") -> RoutineService:
        settings = Settings(_env_file=None, timezone="America/Los_Angeles", routine_parent_pin=pin)
        return RoutineService(settings, HubDatabase(self.path))

    def _done(self, **kw) -> list:
        return [s["id"] for r in self.svc.get_today(**kw)["routines"] for s in r["steps"] if s["done"]]


class TestRoutineService(RoutineCase):
    def test_every_step_is_unique_and_has_a_picture(self) -> None:
        steps = [s for _, _, group in ROUTINES for s in group]
        self.assertEqual(len(STEP_IDS), len(steps))
        for _, label, emoji in steps:
            self.assertTrue(label and emoji and not emoji.isascii(), label)

    def test_steps_toggle_and_survive_restart(self) -> None:
        self.assertTrue(self.svc.set_done("m-teeth", True))
        self.svc.set_done("m-teeth", True)
        self.svc.set_done("b-story", True)
        self.svc = self._service()
        self.assertEqual(self._done(), ["m-teeth", "b-story"])
        self.svc.set_done("m-teeth", False)
        self.assertEqual(self._done(), ["b-story"])
        self.assertFalse(self.svc.set_done("nope", True))

    def test_chart_starts_fresh_at_local_midnight(self) -> None:
        late = datetime(2026, 7, 2, 6, 59, tzinfo=timezone.utc)  # 11:59 PM in Los Angeles
        self.svc.set_done("b-story", True, now=late)
        self.assertEqual(self._done(now=late), ["b-story"])
        self.assertEqual(self._done(now=late + timedelta(minutes=1)), [])

    def test_only_the_routine_for_the_time_of_day_shows(self) -> None:
        def at(hour: int, minute: int = 0) -> tuple:
            data = self.svc.get_today(now=datetime(2026, 7, 2, 7, 0, tzinfo=timezone.utc) + timedelta(hours=hour, minutes=minute))
            return data["show"], data["switch_s"]

        self.assertEqual([at(0), at(13, 59), at(14), at(23, 59)],
                         [("morning", 14 * 3600 + 1), ("morning", 61), ("bedtime", 10 * 3600 + 1), ("bedtime", 61)])

    def test_finished_step_stays_locked_for_15_minutes(self) -> None:
        def left(at: datetime) -> int:
            return self.svc.get_today(now=at)["routines"][0]["steps"][0]["locked_s"]

        start = datetime(2026, 7, 2, 16, 0, tzinfo=timezone.utc)
        self.assertEqual((LOCK_S, left(start)), (900, 0))
        self.svc.set_done("m-potty", True, now=start)
        self.svc.set_done("m-potty", True, now=start + timedelta(minutes=5))  # a repeat does not extend it
        self.svc = self._service()  # nor does a restart end it
        self.assertEqual([left(start + timedelta(minutes=m)) for m in (0, 5, 15, 60)], [900, 600, 0, 0])

    def test_pin_guards_only_locked_steps_and_pauses_after_wrong_tries(self) -> None:
        start = datetime(2026, 7, 2, 16, 0, tzinfo=timezone.utc)
        self.svc.set_done("m-potty", True, now=start)
        self.assertIsNone(self.svc.undo_refusal("m-potty", now=start))  # no PIN set
        self.svc = self._service("2468")
        refuse = lambda pin="", s=0, step="m-potty": self.svc.undo_refusal(step, pin, now=start + timedelta(seconds=s))
        self.assertEqual([refuse() for _ in range(6)], ["wrong_pin"] * 6)  # a page that sends no PIN is not a guess
        self.assertIsNone(refuse("2468"))
        self.assertIsNone(refuse(step="m-teeth"))
        self.assertEqual([refuse("0000") for _ in range(5)], ["wrong_pin"] * 4 + ["wait"])
        self.assertEqual(refuse("2468", 299), "wait")
        self.assertIsNone(refuse("2468", 300))
        self.assertIsNone(refuse(s=900))  # unlocked by now
        with self.assertLogs("app.routine_service", "WARNING") as logs:
            self.svc = self._service("12ab")
        self.assertNotIn("12ab", logs.output[0])
        self.assertEqual(refuse("12ab"), "wrong_pin")

    def test_database_from_before_the_lock_still_works(self) -> None:
        with sqlite3.connect(self.path) as conn:
            conn.execute("DROP TABLE routine_done")
            conn.execute("CREATE TABLE routine_done (day TEXT NOT NULL, step TEXT NOT NULL, PRIMARY KEY (day, step))")
            conn.execute("INSERT INTO routine_done VALUES ('2026-07-02', 'm-potty')")
        conn.close()
        self.svc = self._service()
        step = self.svc.get_today(now=datetime(2026, 7, 2, 16, 0, tzinfo=timezone.utc))["routines"][0]["steps"][0]
        self.assertEqual((step["done"], step["locked_s"]), (True, 0))


class TestRoutineApi(RoutineCase):
    def test_change_reaches_every_screen(self) -> None:
        from fastapi.testclient import TestClient

        client, broadcast = TestClient(main.app), AsyncMock()
        with patch.object(main, "routine_service", self.svc), patch.object(main.ws_manager, "broadcast", broadcast):
            self.assertEqual(client.patch("/api/routine/m-potty", json={"done": True}).status_code, 200)
            self.assertEqual(broadcast.await_args.args[0]["type"], "routine_update")
            self.assertTrue(client.get("/api/routine").json()["routines"][0]["steps"][0]["done"])
            self.assertEqual(client.patch("/api/routine/nope", json={"done": True}).status_code, 404)
            self.assertEqual(broadcast.await_count, 1)

    def test_early_undo_needs_the_pin_and_never_reveals_it(self) -> None:
        from fastapi.testclient import TestClient

        self.svc = self._service("2468")
        client = TestClient(main.app)
        undo = lambda **pin: client.patch("/api/routine/m-potty", json={"done": False, **pin}).status_code
        with patch.object(main, "routine_service", self.svc), patch.object(main.ws_manager, "broadcast", AsyncMock()):
            client.patch("/api/routine/m-potty", json={"done": True})
            body = client.get("/api/routine")
            self.assertTrue(body.json()["needs_pin"])
            self.assertNotIn("2468", body.text)
            self.assertEqual([undo(), undo(pin="1111")], [403, 403])
            self.assertEqual(self._done(), ["m-potty"])
            self.assertEqual(undo(pin="2468"), 200)
            self.assertEqual(self._done(), [])
            client.patch("/api/routine/m-potty", json={"done": True})
            self.assertEqual([undo(pin="1111") for _ in range(5)][-1], 429)


_HARNESS = _DOM + """
const { renderRoutine } = await import("./routine.js");
let now = 1000000; Date.now = () => now;
let timers = [], ids = 0; globalThis.setTimeout = (fn, ms) => { timers.push({ fn, ms, id: ++ids }); return ids; }; globalThis.clearTimeout = (id) => { timers = timers.filter((t) => t.id !== id); };
const fire = (ms) => { const due = timers.filter((t) => t.ms === ms); timers = timers.filter((t) => t.ms !== ms); due.forEach((t) => t.fn()); return due.length; };
const locked = (c) => c.attrs["aria-disabled"] === "true";
const data = (...done) => ({ lock_s: 900, routines: [{ id: "morning", title: "Morning", steps: ["a", "b"].map((id) => ({ id, label: id, emoji: "🪥", done: done.includes(id), locked_s: 0 })) }] });
const calls = []; let ok = true;
globalThis.fetch = async (url, o) => { calls.push([o.method, url, o.body]); return { ok, status }; };
let status = 200;
const root = new El("div"), out = {};
renderRoutine(root, data());
const cards = root.querySelector(".routine-cards").children;
const look = () => [cards.map((c) => c.className.includes("is-done")), root.querySelector(".routine-cheer").textContent, root.querySelector(".routine-flower").innerHTML.split("fill-opacity").length - 1];
out.start = look();
out.emoji = root.querySelector(".routine-emoji").textContent;
await cards[0].on.click(); now += 100; await cards[0].on.click();
out.doubleTap = [look(), calls.length, calls[0]];
now += 14 * 60000; await cards[0].on.click();
out.locked = [look()[0], locked(cards[0]), locked(cards[1]), calls.length];
now += 60001; timers[0].fn();
out.unlocked = [look()[0], locked(cards[0]), timers.length];
const fromHub = data("a"); fromHub.routines[0].steps[0].locked_s = 60; renderRoutine(root, fromHub);
out.lockedElsewhere = [locked(cards[0]), timers.map((t) => t.ms)];
const note = root.querySelector(".routine-note"), hold = () => { cards[0].on.pointerdown(); return fire(3000); };
cards[1].on.pointerdown(); out.holdOpen = fire(3000);
cards[0].on.pointerdown(); cards[0].on.pointerup(); out.shortHold = [fire(3000), note.textContent];
hold(); await cards[0].on.click(); out.ask = [note.textContent, look()[0], calls.length];
note.querySelector(".routine-keep").on.click(); out.keep = [note.textContent, look()[0]];
hold(); fire(8000); out.askEnds = note.textContent;
hold(); ok = false; note.querySelector(".routine-undo").on.click(); await new Promise(setImmediate);
out.undoFailed = [look()[0], locked(cards[0])];
hold(); ok = true; note.querySelector(".routine-undo").on.click(); await new Promise(setImmediate);
out.parentUndo = [look()[0], locked(cards[0]), calls.at(-1)[2], note.textContent];
const pinData = data("a"); pinData.needs_pin = true; pinData.routines[0].steps[0].locked_s = 60; renderRoutine(root, pinData);
const type = async (keys) => { for (const k of keys) root.querySelector(".routine-pin-keys").children.find((b) => b.textContent === k).on.click(); await new Promise(setImmediate); };
const pinText = () => root.querySelector(".routine-pin-message").textContent;
const corner = () => root.querySelector(".routine-pin-corner"), filled = () => root.querySelector(".routine-pin-dots").children.map((d) => d.className === "is-on");
hold(); const sent = calls.length, empty = corner().textContent;
await type("12"); const typed = corner().textContent; corner().on.click(); await type("4"); out.pinTyping = [filled(), empty, typed, calls.length - sent];
ok = false; status = 403; await type("56"); out.pinWrong = [calls.at(-1)[2], look()[0], locked(cards[0]), pinText(), filled().includes(true), corner().textContent];
status = 429; await type("1456"); out.pinWait = pinText();
ok = true; await type("2468"); out.pinRight = [look()[0], locked(cards[0]), note.textContent];
renderRoutine(root, pinData); hold(); corner().on.click(); out.pinCancel = note.textContent;
hold(); fire(30000); out.pinCloses = note.textContent;
renderRoutine(root, data("a", "b"));
out.allDone = look();
out.sameCards = root.querySelector(".routine-cards").children[0] === cards[0];
now += 5000; ok = false; await cards[1].on.click();
out.failed = [look()[0], root.querySelector(".routine-note").textContent !== ""];
now += 5000; ok = true; await cards[1].on.click();
out.undo = [look()[0], root.querySelector(".routine-note").textContent];
const both = (show) => { const d = data(); d.routines.push({ ...data().routines[0], id: "bedtime", title: "Bedtime" }); return { ...d, show, switch_s: 50 }; };
const titles = () => root.children.slice(0, -1).map((p) => p.querySelector(".routine-title").textContent);
renderRoutine(root, both("morning")); out.timeOfDay = [titles()];
globalThis.fetch = async () => { throw new Error("away"); }; fire(50000); await new Promise(setImmediate); out.timeOfDay.push(titles());
globalThis.fetch = async () => ({ ok: true, json: async () => both("bedtime") }); fire(60000); await new Promise(setImmediate); out.timeOfDay.push(titles());
const swap = () => root.querySelector(".routine-swap").on.click(), checks = () => root.querySelector(".routine-cards").children.map((c) => c.className.includes("is-done"));
swap(); out.byHand = [titles()];
globalThis.fetch = async () => ({ ok: true }); now += 5000; await root.querySelector(".routine-cards").children[0].on.click();
swap(); out.byHand.push(titles(), checks()); swap(); out.byHand.push(titles(), checks());
renderRoutine(root, both("bedtime")); out.byHand.push(titles());
globalThis.fetch = async () => ({ ok: true, json: async () => both("bedtime") }); fire(50000); await new Promise(setImmediate); out.byHand.push(titles());
console.log(JSON.stringify(out));
"""


_STAGE_HARNESS = """
const { createStage } = await import("./js/routine3d.js");
const { loadArt } = await import("./js/routine-models.js");
const { THREE } = await import("./js/routine-basics.js");
const { bake } = await import("./js/routine-bake.js");
const ids = JSON.parse(process.argv[2]), out = {};
let queue = [], renders = 0, now = 0;
globalThis.requestAnimationFrame = (f) => queue.push(f);
globalThis.cancelAnimationFrame = () => { queue = []; };
const run = (ms) => { let frames = 0; for (const end = now + ms; now < end && queue.length; now += 33) { const q = queue; queue = []; q.forEach((f) => f(now)); frames++; } return frames; };
console.warn = () => {};
const art = await loadArt(), { MODELS } = art, spare = (await loadArt("lowpoly")).MODELS;
const every = [...Object.entries(MODELS), ...Object.entries(spare).map(([k, make]) => [`lowpoly ${k}`, make])];
out.backupMissing = Object.keys(MODELS).filter((k) => !(k in spare));
const fake = () => ({ domElement: {}, setSize() {}, render() { renders++; } });
const stage = createStage(art, fake);
const pen = { clearRect() {}, drawImage() {} };
out.missing = ids.filter((id) => !stage.has(id));
let ready = 0;
ids.forEach((id) => stage.add(id, { clientWidth: 280, clientHeight: 170, width: 0, height: 0, getContext: () => pen }, () => ready++));
stage.resize(); run(33);
out.onePerFrame = renders; run(5000);
out.stillPictures = [renders, ready];
out.idle = queue.length;
stage.playAll();
out.showEnds = [run(60000) < 200, queue.length];
stage.play(ids[0], { celebrate: true }); run(500); stage.stop();
out.stopped = queue.length;
// Every model must move during each of its shows, stay on its card, and end exactly where it started, without a jump
const each = (m) => [...Array(m.shows || 1).keys()];
out.fewShows = Object.entries(MODELS).filter(([, make]) => make().shows !== 6).map(([name]) => name);
const pose = (m, p, show = 0) => { m.tick(p, false, false, show); m.group.updateMatrixWorld(true); const all = []; m.group.traverseVisible((o) => all.push(...o.matrixWorld.elements.map((v) => Math.round(v * 1e4) / 1e4 + 0))); return JSON.stringify(all); };
out.bad = every.filter(([, make]) => {
  const m = make(), rest = pose(m, 0), size = new THREE.Box3().setFromObject(m.group).getSize(new THREE.Vector3());
  return each(m).some((s) => [pose(m, 0.4, s), pose(m, 0.6, s)].includes(rest) || pose(m, 0, s) !== rest) || rest.includes("null") || !(size.y > 1 && size.y < 3 && size.x < 4);
}).map(([name]) => name);
const spots = (m, p, show) => { m.tick(p, false, false, show); m.group.updateMatrixWorld(true); const all = []; m.group.traverseVisible((o) => { if (o.isMesh) all.push([o, o.matrixWorld.elements.slice()]); }); return new Map(all); };
out.jumps = Object.entries(MODELS).flatMap(([name, make]) => { const m = make(); return each(m).filter((s) => { const rest = spots(m, 0, s);
  return [0.002, 0.998].some((p) => [...spots(m, p, s)].some(([o, at]) => rest.has(o) && at.some((v, i) => Math.abs(v - rest.get(o)[i]) > 0.12))); }).map((s) => `${name} ${s}`); });
out.lostParts = Object.entries(MODELS).flatMap(([name, make]) => { const m = make(); return each(m).filter((s) => [...Array(19).keys()].some((i) => { m.tick((i + 1) / 20, false, false, s); const b = new THREE.Box3().setFromObject(m.group); return b.max.y > 2.6 || b.min.y < -2 || b.max.x > 2.4 || b.min.x < -2.4; })).map((s) => `${name} ${s}`); });
// Finishing a step picks one of the shows at random, never the same twice in a row; opening the page always plays the first
const used = [], spy = (n) => () => ({ group: new THREE.Group().add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial())), shows: n, tick(p, d, j, show = 0) { if (p > 0) used.push(show); } });
const picks = createStage({ MODELS: { x: spy(6) } }, fake);
picks.add("m-x", { clientWidth: 280, clientHeight: 170, width: 0, height: 0, getContext: () => pen }); picks.resize(); run(200);
const seen = (go) => { go(); used.length = 0; run(4000); return [...new Set(used)]; };
const taps = [...Array(80)].map(() => seen(() => picks.play("m-x", { celebrate: true })));
out.random = [taps.every((t) => t.length === 1), new Set(taps.flat()).size, taps.some((t, i) => i && t[0] === taps[i - 1][0]), seen(() => picks.playAll())];
queue = [];
// Fusing the still parts must not shift, drop or freeze anything at any moment of the show
const box = (m, p, show) => { m.tick(p, false, false, show); m.group.updateMatrixWorld(true); const b = new THREE.Box3(); m.group.traverseVisible((o) => { if (o.isMesh) b.union(new THREE.Box3().setFromObject(o, true)); }); return [...b.min, ...b.max]; };
const area = (m, p, show) => { m.tick(p, false, false, show); m.group.updateMatrixWorld(true); let sum = 0; const v = [0, 1, 2].map(() => new THREE.Vector3()), t = new THREE.Triangle(), at = new THREE.Matrix4();
  m.group.traverseVisible((o) => { if (!o.isMesh) return; const g = o.geometry, a = g.attributes.position, n = g.index ? g.index.count : a.count;
    for (let c = 0; c < (o.isInstancedMesh ? o.count : 1); c++) { at.copy(o.matrixWorld); if (o.isInstancedMesh) { const l = new THREE.Matrix4(); o.getMatrixAt(c, l); at.multiply(l); }
      for (let i = 0; i < n; i += 3) { v.forEach((q, k) => q.fromBufferAttribute(a, g.index ? g.index.getX(i + k) : i + k).applyMatrix4(at)); sum += t.set(...v).getArea(); } } }); return sum; };
const meshes = (m) => { let n = 0; m.group.traverse((o) => { n += o.isMesh ? 1 : 0; }); return n; };
out.fusedWrong = every.filter(([, make]) => {
  const plain = make(), fused = bake(make());
  return meshes(fused) >= meshes(plain) || each(plain).some((show) => (show ? [0.23, 0.57] : [0, 0.23, 0.4, 0.71]).some((p) => {
    const a = box(plain, p, show), b = box(fused, p, show), s = area(plain, p, show);
    return a.some((x, i) => Math.abs(x - b[i]) > 0.01) || Math.abs(s - area(fused, p, show)) / s > 0.001;
  }));
}).map(([name]) => name);
// A picture that cannot be built is replaced by its low-poly version, and the others carry on; if that fails too, the emoji stays
const broken = () => { throw new Error("broken"); }, shown = [], settle = () => new Promise(setImmediate);
const tryOut = async (backup) => {
  shown.length = 0; queue = [];
  const s = createStage({ MODELS: { ...MODELS, teeth: broken }, backup }, fake);
  ["m-teeth", "m-hair"].forEach((id) => s.add(id, { clientWidth: 280, clientHeight: 170, width: 0, height: 0, getContext: () => pen }, () => shown.push(id)));
  s.resize(); run(500); await settle(); run(500); await settle(); run(500);
  return [[...shown], queue.length];
};
out.backup = [await tryOut(art.backup), await tryOut(async () => ({ teeth: broken })), await tryOut(async () => { throw new Error("away"); })];
queue = [];
// The grumpy sun smiles once sunscreen is on: midway through that show, and from then on; it scowls again after an undo
const sun = bake(MODELS.sunscreen()), mood = (...a) => { sun.tick(...a); let n = 0; sun.group.traverseVisible((o) => { if (o.isMesh) n += (o.geometry.index || o.geometry.attributes.position).count; }); return n; };
const scowl = mood(0), smile = mood(0, true);
out.sun = [scowl !== smile, mood(0.3, true, true) !== mood(0.3, true), mood(0.7, true, true) === mood(0.7, true), mood(0) === scowl];
// However it is finished, those three end up in their finished look
out.finish = ["sunscreen", "teeth", "hair"].flatMap((name) => { const m = bake(MODELS[name]()), looks = (...a) => { m.tick(...a); let n = 0; m.group.traverseVisible((o) => { if (o.isMesh) n += (o.geometry.index || o.geometry.attributes.position).count; }); return n; };
  return each(m).filter((s) => looks(0.99, true, true, s) !== looks(0.99, true, false, s) || looks(0.1, true, true, s) === looks(0.1, true, false, s)).map((s) => `${name} ${s}`); });
// The tooth is dirty until brushed: spots go one by one while finishing the step, and it stays clean afterwards
// The hair works the same way: messy, combed during that show, then in two ponytails
for (const name of ["teeth", "hair"]) {
  const m = bake(MODELS[name]()), looks = (...a) => { m.tick(...a); let n = 0; m.group.traverseVisible((o) => { if (o.isMesh) n += (o.geometry.index || o.geometry.attributes.position).count; }); return n; };
  out[name] = [looks(0) !== looks(0, true), looks(0.4, true, true) !== looks(0.4, true), looks(0.99, true, true) === looks(0.99, true), looks(0) === looks(0, false)];
}
renders = 0; stage.setDone("m-sunscreen", true); stage.setDone("m-sunscreen", true); run(500); out.redrawn = [renders, queue.length];
console.log(JSON.stringify(out));
"""


class TestRoutineFrontend(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_every_step_has_a_3d_show_that_ends(self) -> None:
        static = HUB_DIR / "app/static"
        with tempfile.TemporaryDirectory() as td:
            shutil.copytree(static / "vendor", Path(td) / "vendor")
            shutil.copytree(static / "js", Path(td) / "js")
            (Path(td) / "package.json").write_text('{"type": "module"}', encoding="utf-8")
            (Path(td) / "harness.js").write_text(_STAGE_HARNESS, encoding="utf-8")
            res = subprocess.run(["node", "harness.js", json.dumps(sorted(STEP_IDS))], cwd=td, capture_output=True, text=True, timeout=30)
        self.assertEqual(res.returncode, 0, res.stderr)
        self.assertEqual(json.loads(res.stdout), {
            "missing": [], "onePerFrame": 1, "stillPictures": [len(STEP_IDS)] * 2,
            "idle": 0,              # a still chart asks for no frames
            "showEnds": [True, 0],
            "stopped": 0, "bad": [], "fewShows": [], "jumps": [], "lostParts": [], "finish": [], "random": [True, 6, False, [0]], "fusedWrong": [], "backupMissing": [],
            "backup": [[["m-hair", "m-teeth"], 0], [["m-hair"], 0], [["m-hair"], 0]],
            "sun": [True, True, True, True], "teeth": [True] * 4, "hair": [True] * 4, "redrawn": [1, 0],
        })

    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_taps_finish_steps_and_failures_are_put_back(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            shutil.copy(HUB_DIR / "app/static/js/routine.js", td)
            (Path(td) / "package.json").write_text('{"type": "module"}', encoding="utf-8")
            (Path(td) / "harness.js").write_text(_HARNESS, encoding="utf-8")
            res = subprocess.run(["node", "harness.js"], cwd=td, capture_output=True, text=True, timeout=30)
        self.assertEqual(res.returncode, 0, res.stderr)
        self.assertEqual(json.loads(res.stdout), {
            "timeOfDay": [["Morning"], ["Morning"], ["Bedtime"]],  # one at a time; tries again if the hub is away
            "byHand": [["Morning"], ["Bedtime"], [False, False], ["Morning"], [True, False],  # each keeps its own checks
                       ["Morning"], ["Bedtime"]],  # an update from the hub leaves the choice alone; the time of day ends it
            "start": [[False, False], "", 2],
            "emoji": "🪥",
            "doubleTap": [[[True, False], "", 1], 1, ["PATCH", "/api/routine/a", '{"done":true}']],
            "locked": [[True, False], True, False, 1],      # taps do nothing for 15 minutes; other steps still work
            "unlocked": [[True, False], False, 0],       # then it can be undone
            "lockedElsewhere": [True, [60050]],               # after a reload or a tap on another screen
            "holdOpen": 0,                                  # only a locked card can be held
            "shortHold": [0, ""],
            "ask": ["Undo “a”?UndoKeep", [True, False], 1],  # nothing changes until it is confirmed
            "keep": ["", [True, False]],
            "askEnds": "",
            "undoFailed": [[True, False], True],            # not saved: still done and still locked
            "parentUndo": [[False, False], False, '{"done":false}', ""],
            "pinTyping": [[True, True, False, False], "Cancel", "Delete", 0],                      # nothing is sent until all 4 digits are in
            "pinWrong": ['{"done":false,"pin":"1456"}', [True, False], True, "Wrong PIN. Try again.", False, "Cancel"],
            "pinCancel": "",
            "pinWait": "Too many tries. Wait 5 minutes.",
            "pinRight": [[False, False], False, ""],
            "pinCloses": "",
            "allDone": [[True, True], "All done! 🎉", 0],
            "sameCards": True,                    # a live update never swaps a card mid-tap
            "failed": [[True, True], True],       # not saved: check goes back, message shown
            "undo": [[True, False], ""],
        })


if __name__ == "__main__":
    unittest.main()
