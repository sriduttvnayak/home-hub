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
        art = (HUB_DIR / "app/static/js/routine-art.js").read_text(encoding="utf-8")
        for _, _, picture in steps:
            self.assertIn(f"  {picture}: pic(", art)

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
const data = (...done) => ({ routines: [{ id: "morning", title: "Morning", steps: ["a", "b"].map((id) => ({ id, label: id, art: "teeth", done: done.includes(id) })) }] });
const calls = []; let ok = true;
globalThis.fetch = async (url, o) => { calls.push([o.method, url, o.body]); return { ok }; };
const root = new El("div"), out = {};
renderRoutine(root, data());
const cards = root.querySelector(".routine-cards").children;
const look = () => [cards.map((c) => c.className.includes("is-done")), root.querySelector(".routine-stars").textContent];
out.start = look();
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


class TestRoutineFrontend(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_taps_star_steps_and_failures_are_put_back(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            for name in ("routine.js", "routine-art.js"):
                shutil.copy(HUB_DIR / "app/static/js" / name, td)
            (Path(td) / "package.json").write_text('{"type": "module"}', encoding="utf-8")
            (Path(td) / "harness.js").write_text(_HARNESS, encoding="utf-8")
            res = subprocess.run(["node", "harness.js"], cwd=td, capture_output=True, text=True, timeout=30)
        self.assertEqual(res.returncode, 0, res.stderr)
        self.assertEqual(json.loads(res.stdout), {
            "start": [[False, False], "☆☆"],
            "doubleTap": [[[True, False], "★☆"], 1, ["PATCH", "/api/routine/a", '{"done":true}']],
            "allDone": [[True, True], "All done! 🎉"],
            "sameCards": True,                    # a live update never swaps a card mid-tap
            "failed": [[True, True], True],       # not saved: star goes back, message shown
            "undo": [[True, False], ""],
        })


if __name__ == "__main__":
    unittest.main()
