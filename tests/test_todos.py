"""Tests: family to-do quadrant (storage, API, and the real browser module)."""
from __future__ import annotations

import json
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import AsyncMock, patch

HUB_DIR = Path(__file__).resolve().parents[1] / "hub"
if str(HUB_DIR) not in sys.path:
    sys.path.insert(0, str(HUB_DIR))

from app import main
from app.config import Settings
from app.db import HubDatabase
from app.todo_service import TodoError, TodoService

PEOPLE = [{"name": "Ann", "color": "#facc15"}, {"name": "Family", "color": "#38bdf8"}]


class TodoCase(unittest.TestCase):
    def setUp(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = str(Path(tmp.name) / "hub.db")
        self.svc = self._service()

    def _service(self, owners: str = "Ann, Bob,Cat,Family") -> TodoService:
        return TodoService(Settings(_env_file=None, todo_owners=owners), HubDatabase(self.path), lambda: PEOPLE)

    def _items(self, owner: str, **kw) -> list:
        return next(o["items"] for o in self.svc.get_all(**kw)["owners"] if o["name"] == owner)


class TestTodoService(TodoCase):
    def test_owners_colors_and_the_configured_theme(self) -> None:
        owners = self.svc.owners()
        self.assertEqual([o["name"] for o in owners], ["Ann", "Bob", "Cat", "Family"])
        self.assertEqual((owners[0]["color"], owners[3]["color"]), ("#facc15", "#38bdf8"))
        self.assertEqual(len({o["color"] for o in owners}), 4)

        self.assertFalse(any(o["princess"] for o in self.svc.owners()))
        self.svc.settings.todo_princess_owner = "cat"
        self.assertEqual([o["name"] for o in self.svc.owners() if o["princess"]], ["Cat"])

    def test_add_complete_reopen_and_survive_restart(self) -> None:
        self.assertEqual(self.svc.add("bob", "  buy   milk "), "Added buy milk for Bob")
        self.svc.add("Bob", "second")
        first = self._items("Bob")[0]
        self.svc.set_done(first["id"], True)
        self.svc = self._service()
        self.assertEqual([(t["title"], t["done"]) for t in self._items("Bob")], [("second", False), ("buy milk", True)])
        self.svc.set_done(first["id"], False)
        self.assertEqual(self._items("Bob")[0], {"id": first["id"], "title": "buy milk", "done": False})

    def test_finished_items_leave_after_midnight_but_open_ones_stay(self) -> None:
        self.svc.add("Ann", "done today")
        self.svc.add("Ann", "still open")
        self.svc.set_done(self._items("Ann")[0]["id"], True)
        tomorrow = datetime.now(timezone.utc) + timedelta(days=1)
        self.assertEqual(len(self._items("Ann")), 2)
        self.assertEqual([t["title"] for t in self._items("Ann", now=tomorrow)], ["still open"])

    def test_bad_requests_are_explained(self) -> None:
        for owner, title in (("Zed", "x"), ("Ann", "   "), ("Ann", "x" * 141)):
            with self.assertRaises(TodoError):
                self.svc.add(owner, title)
        with self.assertRaises(TodoError):
            self.svc.set_done(999, True)


class TestTodoApi(TodoCase):
    def test_changes_reply_and_reach_every_dashboard(self) -> None:
        from fastapi.testclient import TestClient

        client = TestClient(main.app)  # no lifespan: background loops stay off
        broadcast = AsyncMock()
        with patch.object(main, "todo_service", self.svc), patch.object(main.ws_manager, "broadcast", broadcast):
            res = client.post("/api/todos", json={"owner": "Cat", "title": "Feed fish"})
            self.assertEqual((res.status_code, res.json()["result"], res.json()["message"]),
                             (200, "ok", "Added Feed fish for Cat"))
            todo_id = self._items("Cat")[0]["id"]
            self.assertTrue(client.patch(f"/api/todos/{todo_id}", json={"done": True}).json()["todos"]["owners"][2]["items"][0]["done"])
            self.assertEqual(client.delete(f"/api/todos/{todo_id}").status_code, 200)
            self.assertEqual(client.get("/api/todos").json()["owners"][2]["items"], [])
            self.assertEqual(broadcast.await_count, 3)
            self.assertEqual(broadcast.await_args.args[0]["type"], "todo_update")

            bad = client.post("/api/todos", json={"owner": "Zed", "title": "x"})
            self.assertEqual((bad.status_code, bad.json()["result"]), (422, "failed"))
            self.assertEqual(broadcast.await_count, 3)
        self.assertIn("todo-page.js", client.get("/todo").text)
        self.assertIn("todo.js", client.get("/static/js/todo-page.js").text)


_DOM = """
class El {
  constructor(tag) { this.tag = tag; this.children = []; this.dataset = {}; this.className = ""; this.value = "";
    this.on = {}; this.attrs = {}; this.style = { setProperty() {} }; this._t = ""; }
  set textContent(t) { this._t = String(t); this.children = []; }
  get textContent() { return this._t + this.children.map((c) => c.textContent).join(""); }
  append(...c) { this.children.push(...c); }
  replaceChildren(...c) { this.children = c; }
  setAttribute(k, v) { this.attrs[k] = v; }
  addEventListener(k, f) { this.on[k] = f; }
  querySelector(s) { for (const c of this.children) { if (c.className.split(" ").includes(s.slice(1))) return c;
    const r = c.querySelector(s); if (r) return r; } return null; }
}
globalThis.document = { createElement: (t) => new El(t) };
"""

_HARNESS = _DOM + """
const { renderTodos, applyThemes } = await import("./todo.js");
const { THEMES, themeForHour } = await import("./themes.js");
const data = (title) => ({ owners: ["A", "B", "C", "D"].map((n) => ({ name: n, color: "#fff", items: [{ id: 7, title, done: false }] })) });
const calls = []; let ok = true;
globalThis.fetch = async (url, o) => { calls.push([o.method, url, o.body]); if (!ok) throw new Error(); return { ok: true, json: async () => ({ todos: data("new") }) }; };
const root = new El("div"), out = {};
renderTodos(root, data("<b>x</b>"));
out.squares = root.children.length;
out.title = root.querySelector(".todo-title").textContent;
const input = root.querySelector(".todo-input"), form = root.querySelector(".todo-form");
input.value = "half typed"; renderTodos(root, data("other"));
out.typing = root.querySelector(".todo-input") === input && input.value;
ok = false; await form.on.submit({ preventDefault() {} });
out.failed = [input.value, root.querySelector(".todo-note").textContent !== ""];
ok = true; const n = calls.length;
await Promise.all([form.on.submit({ preventDefault() {} }), form.on.submit({ preventDefault() {} })]);
out.saved = [input.value, calls.length - n, root.querySelector(".todo-title").textContent];
await root.querySelector(".todo-toggle").on.click();
out.toggle = calls.at(-1);
const finished = data("done one"); finished.owners[0].items[0].done = true; renderTodos(root, finished);
const del = root.querySelector(".todo-delete"), c0 = calls.length;
await del.on.click(); out.firstTap = [calls.length - c0, del.textContent];
await del.on.click(); out.secondTap = calls.at(-1).slice(0, 2);
const H = 3600000, seq = Array.from({ length: 7000 }, (_, h) => themeForHour(new Date(1798000000000 + h * H)).id);
out.repeats = seq.filter((t, i) => i && t === seq[i - 1]).length;
out.share = THEMES.every((t) => Math.abs(seq.filter((x) => x === t.id).length - seq.length / THEMES.length) <= 2);
out.orders = new Set(Array.from({ length: 100 }, (_, r) => seq.slice(r * THEMES.length, (r + 1) * THEMES.length).join())).size > 50;
const D = Date; let now = 1798000000000; globalThis.Date = class extends D { constructor(...a) { a.length ? super(...a) : super(now); } };
const themed = data("x"); themed.owners[2].princess = true; renderTodos(root, themed);
const typed = root.children[2].querySelector(".todo-input"), before = root.children[2].dataset.theme; typed.value = "keep me";
now += H; applyThemes(root);
out.themed = [root.children.map((c) => Boolean(c.dataset.theme)), before !== root.children[2].dataset.theme,
  root.children[2].querySelector(".todo-input").value];
console.log(JSON.stringify(out));
"""


class TestTodoFrontend(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_board_keeps_typing_and_handles_failures(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            for name in ("todo.js", "themes.js", "scenes.js"):
                shutil.copy(HUB_DIR / "app/static/js" / name, td)
            (Path(td) / "package.json").write_text('{"type": "module"}', encoding="utf-8")
            (Path(td) / "harness.js").write_text(_HARNESS, encoding="utf-8")
            res = subprocess.run(["node", "harness.js"], cwd=td, capture_output=True, text=True, timeout=30)
        self.assertEqual(res.returncode, 0, res.stderr)
        self.assertEqual(json.loads(res.stdout), {
            "squares": 4,
            "title": "<b>x</b>",                     # shown as text, not HTML
            "typing": "half typed",                  # a live update keeps the input
            "failed": ["half typed", True],          # not saved: text kept, message shown
            "saved": ["", 1, "new"],                 # double tap adds once
            "toggle": ["PATCH", "/api/todos/7", '{"done":true}'],
            "firstTap": [0, "Delete?"],              # a stray tap never deletes
            "secondTap": ["DELETE", "/api/todos/7"],
            "repeats": 0,                            # never the same theme two hours running
            "share": True,                           # every theme gets equal time
            "orders": True,                          # shuffled, not a fixed cycle
            "themed": [[False, False, True, False], True, "keep me"],
        })


class TestMemberPage(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_sidebar_views_swap_and_close_on_tab_change(self) -> None:
        from test_freshness_regression import _run_frontend

        out = _run_frontend("""
const { setFamilyView } = await import("./core.js");
const { renderCalendar } = await import("./family.js");
const memberViews = () => ["member-view", "member-tasks", "member-calendar", "family-layout"].filter((id) => !hidden(id));
const hidden = (id) => document.getElementById(id).classList.contains("hidden");
const view = () => [hidden("member-view"), hidden("family-layout"), hidden("todo-board")];
switchTab("family"); out.home = view();
setFamilyView("tasks"); out.tasks = view();
renderCalendar({ events: [], people: [] }); out.tasksAfterUpdate = view();
setFamilyView("routines"); out.routines = view();
setFamilyView("member-tasks"); out.memberTasks = memberViews();
setFamilyView("member-calendar"); out.memberCalendar = memberViews();
switchTab("around"); out.left = [...view(), state.familyView];
setFamilyView("tasks"); out.fromOtherTab = [...view(), state.activeTab];
switchTab("family"); out.back = view();
state.calMode = "today"; setFamilyView("home"); out.today = view();
""")
        self.assertEqual(out, {
            "home": [True, False, True],
            "tasks": [True, False, False],
            "tasksAfterUpdate": [True, False, False],  # a calendar update must not hide the quadrant
            "routines": [False, True, True],
            "memberTasks": ["member-tasks"],
            "memberCalendar": ["member-calendar"],
            "left": [True, False, True, "home"],
            "fromOtherTab": [True, False, False, "family"],
            "back": [True, False, True],
            "today": [True, False, False],
        })

    def test_every_sidebar_view_belongs_to_the_right_page(self) -> None:
        html = (HUB_DIR / "app/static/index.html").read_text(encoding="utf-8")
        core = (HUB_DIR / "app/static/js/core.js").read_text(encoding="utf-8")
        buttons = re.findall(r'data-page="([\w-]+)" data-view="([\w-]+)"', html)
        self.assertEqual([v for p, v in buttons if p == "family"], ["home", "tasks"])
        member = dict(re.findall(r'"([\w-]+)": "([\w-]+)"', re.search(r"MEMBER_VIEWS = \{(.*?)\};", core, re.S).group(1)))
        self.assertEqual([v for p, v in buttons if p == "member"], list(member))
        for section in member.values():
            self.assertIn(f'<section id="{section}"', html)

    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_personal_calendar_and_tasks_show_only_that_person(self) -> None:
        from test_freshness_regression import _run_frontend

        out = _run_frontend("""
const { renderCalendar } = await import("./family.js");
const { renderTodos } = await import("./todo.js");
const board = document.getElementById("member-calendar");
const made = [];
const create = document.createElement;
document.createElement = (t) => { const el = create(t); made.push(el); return el; };
const ev = (title, owner) => ({ title, date: "2026-07-10", all_day: true, owners: [{ name: owner, color: "#fff" }] });
state.memberName = "Ann";
const count = (title, owner) => {
  state.selectedPerson = "nobody"; // the family board draws no events, so every card is the personal page's
  made.length = 0;
  renderCalendar({ events: [ev(title, owner)], people: [] });
  return made.filter((el) => String(el.className).startsWith("event-card")).length;
};
out.owned = count("Swim", "Ann");
out.ownCalendar = count("Swim", "Ann school");
out.family = count("Dinner", "Family");
out.named = count("Drive ann's friends", "Bo");
out.other = count("Dentist", "Bo");
out.partOfWord = count("Annual review", "Bo");
const root = { dataset: { memberOnly: "1" }, children: [], replaceChildren(...c) { this.children = c; } };
const node = () => ({ ...create(), append() {}, replaceChildren() {}, querySelector: node, style: { setProperty() {} } });
document.createElement = node;
renderTodos(root, { owners: [{ name: "Ann", color: "#fff", princess: true, items: [] }, { name: "Bo", color: "#fff", items: [] }] });
out.squares = root.children.length;
""")
        self.assertEqual(out, {"owned": 1, "ownCalendar": 1, "family": 1, "named": 1, "other": 0, "partOfWord": 0, "squares": 1})

    def test_page_lives_inside_the_family_tab_and_names_nobody(self) -> None:
        html = (HUB_DIR / "app/static/index.html").read_text(encoding="utf-8")
        family = html[html.index('id="view-family"'):html.index("</main>")]
        self.assertIn('id="member-tab"', family)
        # It shares the tab style but is not a main tab, so main-tab code must skip it
        self.assertNotIn("data-tab", family[family.index('id="member-tab"'):].split(">")[0])
        for name in ("core.js", "app.js"):
            js = (HUB_DIR / "app/static/js" / name).read_text(encoding="utf-8")
            self.assertNotIn('querySelectorAll(".tab-btn")', js)
        self.assertIn('<section id="member-view" class="member-view hidden"></section>', family)


if __name__ == "__main__":
    unittest.main()
