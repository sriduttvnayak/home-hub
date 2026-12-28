"""Tests: the child's daily routine chart (storage, API, and the real browser module)."""
from __future__ import annotations

import json
import shutil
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
from app.routine_service import ROUTINES, STEP_IDS, RoutineService


class RoutineCase(unittest.TestCase):
    def setUp(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = str(Path(tmp.name) / "hub.db")
        self.svc = self._service()

    def _service(self) -> RoutineService:
        return RoutineService(Settings(_env_file=None, timezone="America/Los_Angeles"), HubDatabase(self.path))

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


_HARNESS = _DOM + """
const { renderRoutine } = await import("./routine.js");
let now = 1000000; Date.now = () => now;
const data = (...done) => ({ routines: [{ id: "morning", title: "Morning", steps: ["a", "b"].map((id) => ({ id, label: id, emoji: "🪥", done: done.includes(id) })) }] });
const calls = []; let ok = true;
globalThis.fetch = async (url, o) => { calls.push([o.method, url, o.body]); return { ok }; };
const root = new El("div"), out = {};
renderRoutine(root, data());
const cards = root.querySelector(".routine-cards").children;
const look = () => [cards.map((c) => c.className.includes("is-done")), root.querySelector(".routine-stars").textContent];
out.start = look();
out.emoji = root.querySelector(".routine-emoji").textContent;
await cards[0].on.click(); now += 100; await cards[0].on.click();
out.doubleTap = [look(), calls.length, calls[0]];
renderRoutine(root, data("a", "b"));
out.allDone = look();
out.sameCards = root.querySelector(".routine-cards").children[0] === cards[0];
now += 5000; ok = false; await cards[1].on.click();
out.failed = [look()[0], root.querySelector(".routine-note").textContent !== ""];
now += 5000; ok = true; await cards[1].on.click();
out.undo = [look()[0], root.querySelector(".routine-note").textContent];
console.log(JSON.stringify(out));
"""


_STAGE_HARNESS = """
const { createStage } = await import("./js/routine3d.js");
const { MODELS, THREE } = await import("./js/routine-models.js");
const { bake } = await import("./js/routine-bake.js");
const ids = JSON.parse(process.argv[2]), out = {};
let queue = [], renders = 0, now = 0;
globalThis.requestAnimationFrame = (f) => queue.push(f);
globalThis.cancelAnimationFrame = () => { queue = []; };
const run = (ms) => { let frames = 0; for (const end = now + ms; now < end && queue.length; now += 33) { const q = queue; queue = []; q.forEach((f) => f(now)); frames++; } return frames; };
const stage = createStage(() => ({ domElement: {}, setSize() {}, render() { renders++; } }));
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
// Every model must move during its show, stay on its card, and end exactly where it started
const pose = (m, p) => { m.tick(p); m.group.updateMatrixWorld(true); const all = []; m.group.traverseVisible((o) => all.push(...o.matrixWorld.elements.map((v) => Math.round(v * 1e4) / 1e4 + 0))); return JSON.stringify(all); };
out.bad = Object.entries(MODELS).filter(([, make]) => {
  const m = make(), rest = pose(m, 0), size = new THREE.Box3().setFromObject(m.group).getSize(new THREE.Vector3());
  return pose(m, 0.4) === rest || pose(m, 0) !== rest || rest.includes("null") || !(size.y > 1 && size.y < 3 && size.x < 4);
}).map(([name]) => name);
// Fusing the still parts must not shift, drop or freeze anything at any moment of the show
const box = (m, p) => { m.tick(p); m.group.updateMatrixWorld(true); const b = new THREE.Box3(); m.group.traverseVisible((o) => { if (o.isMesh) b.union(new THREE.Box3().setFromObject(o, true)); }); return [...b.min, ...b.max]; };
const area = (m, p) => { m.tick(p); m.group.updateMatrixWorld(true); let sum = 0; const v = [0, 1, 2].map(() => new THREE.Vector3()), t = new THREE.Triangle(), at = new THREE.Matrix4();
  m.group.traverseVisible((o) => { if (!o.isMesh) return; const g = o.geometry, a = g.attributes.position, n = g.index ? g.index.count : a.count;
    for (let c = 0; c < (o.isInstancedMesh ? o.count : 1); c++) { at.copy(o.matrixWorld); if (o.isInstancedMesh) { const l = new THREE.Matrix4(); o.getMatrixAt(c, l); at.multiply(l); }
      for (let i = 0; i < n; i += 3) { v.forEach((q, k) => q.fromBufferAttribute(a, g.index ? g.index.getX(i + k) : i + k).applyMatrix4(at)); sum += t.set(...v).getArea(); } } }); return sum; };
const meshes = (m) => { let n = 0; m.group.traverse((o) => { n += o.isMesh ? 1 : 0; }); return n; };
out.fusedWrong = Object.entries(MODELS).filter(([, make]) => {
  const plain = make(), fused = bake(make());
  return meshes(fused) >= meshes(plain) || [0, 0.23, 0.4, 0.71].some((p) => {
    const a = box(plain, p), b = box(fused, p), s = area(plain, p);
    return a.some((x, i) => Math.abs(x - b[i]) > 0.01) || Math.abs(s - area(fused, p)) / s > 0.001;
  });
}).map(([name]) => name);
console.log(JSON.stringify(out));
"""


class TestRoutineFrontend(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_every_step_has_a_3d_show_that_ends(self) -> None:
        static = HUB_DIR / "app/static"
        with tempfile.TemporaryDirectory() as td:
            shutil.copytree(static / "vendor", Path(td) / "vendor")
            (Path(td) / "js").mkdir()
            for name in ("routine3d.js", "routine-models.js", "routine-clay.js", "routine-bake.js"):
                shutil.copy(static / "js" / name, Path(td) / "js")
            (Path(td) / "package.json").write_text('{"type": "module"}', encoding="utf-8")
            (Path(td) / "harness.js").write_text(_STAGE_HARNESS, encoding="utf-8")
            res = subprocess.run(["node", "harness.js", json.dumps(sorted(STEP_IDS))], cwd=td, capture_output=True, text=True, timeout=30)
        self.assertEqual(res.returncode, 0, res.stderr)
        self.assertEqual(json.loads(res.stdout), {
            "missing": [], "onePerFrame": 1, "stillPictures": [len(STEP_IDS)] * 2,
            "idle": 0,              # a still chart asks for no frames
            "showEnds": [True, 0],
            "stopped": 0, "bad": [], "fusedWrong": [],
        })

    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_taps_star_steps_and_failures_are_put_back(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            shutil.copy(HUB_DIR / "app/static/js/routine.js", td)
            (Path(td) / "package.json").write_text('{"type": "module"}', encoding="utf-8")
            (Path(td) / "harness.js").write_text(_HARNESS, encoding="utf-8")
            res = subprocess.run(["node", "harness.js"], cwd=td, capture_output=True, text=True, timeout=30)
        self.assertEqual(res.returncode, 0, res.stderr)
        self.assertEqual(json.loads(res.stdout), {
            "start": [[False, False], "☆☆"],
            "emoji": "🪥",
            "doubleTap": [[[True, False], "★☆"], 1, ["PATCH", "/api/routine/a", '{"done":true}']],
            "allDone": [[True, True], "All done! 🎉"],
            "sameCards": True,                    # a live update never swaps a card mid-tap
            "failed": [[True, True], True],       # not saved: star goes back, message shown
            "undo": [[True, False], ""],
        })


if __name__ == "__main__":
    unittest.main()
