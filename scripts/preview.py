#!/usr/bin/env python3
"""Preview the dashboard on this computer with sample to-dos and events, without touching the real hub.

  .venv/bin/python scripts/preview.py                               # http://localhost:8765/
  .venv/bin/python scripts/preview.py --hub http://<pi-host>:8080   # also show live weather, stocks and so on (read only)

Pages: /  the dashboard (its "Hub Offline" banner is expected: there is no live connection here)
       (the sample parent PIN for undoing a routine step is 1234)
       /pictures?ids=m-milk,b-story&at=0,0.4,0.7   routine pictures at chosen moments; leave out ids for all of them;
                 add &show=2 for one of the six shows (0 to 5), or &show=all
                 add &done=1 to see the show for finishing a step
                 add &style=lowpoly to see the backup pictures
"""
from __future__ import annotations

import argparse
import json
import sys
import tempfile
import urllib.request
from datetime import datetime, timedelta
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "hub"))

from app.config import Settings  # noqa: E402
from app.db import HubDatabase  # noqa: E402
from app.pickup_service import PickupService  # noqa: E402
from app.routine_service import RoutineService  # noqa: E402
from app.todo_service import TodoService  # noqa: E402

PEOPLE = [{"name": "Member A", "color": "#38bdf8"}, {"name": "Member B", "color": "#c084fc"}]
OWNERS = ["Member A", "Member B", "Kid", "Family"]
PAGES = {"/": "/static/index.html", "/todo": "/static/todo.html"}


def sample_calendar() -> dict:
    today = datetime.now().replace(minute=0, second=0, microsecond=0)

    def event(day, hour, hours, title, location, all_day=False, owners=PEOPLE[:1]):
        start = today.replace(hour=hour) + timedelta(days=day)
        return {
            "id": f"{title}{day}", "title": title, "date": start.date().isoformat(), "start_iso": start.astimezone().isoformat(),
            "end_iso": (start + timedelta(hours=hours)).astimezone().isoformat(), "all_day": all_day, "location": location,
            "owners": owners, "shared": len(owners) > 1,
        }

    events = [
        event(0, 9, 1, "Dentist", "12 Oak St"), event(0, 13, 2, "Ski rental pickup", "100 Village Rd", owners=PEOPLE),
        event(1, 0, 24, "Family trip", "New York, NY", True, PEOPLE), event(2, 10, 1, "Client meeting", "221 Sample St"),
        event(1, 15, 1, "Kid's swim class", "5 Pool Ln"), event(3, 10, 2, "Birthday party with Kid", "9 Elm St", owners=PEOPLE),
    ]
    for ev, minutes, live in ((events[1], 22, True), (events[3], 14, True), (events[4], 18, False)):
        leave = datetime.fromisoformat(ev["start_iso"]) - timedelta(minutes=minutes)
        ev["leave_by"] = {"iso": (leave - timedelta(minutes=leave.minute % 5)).isoformat(), "drive_min": minutes, "live_traffic": live}
    return {"demo_mode": False, "stale_cache": False, "synced_at_utc": datetime.utcnow().isoformat() + "Z", "people": PEOPLE,
            "events": events, "errors": [], "source_count": 2}


class Preview(SimpleHTTPRequestHandler):
    hub = ""
    todos: TodoService
    routine: RoutineService
    pickup: PickupService

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT / "hub/app"), **kwargs)

    def log_message(self, *args) -> None:
        pass

    def reply(self, body: bytes, kind: str = "application/json", status: int = 200) -> None:
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.end_headers()
        self.wfile.write(body)

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_GET(self) -> None:
        path = self.path.split("?")[0]
        if path == "/pictures":
            return self.reply((ROOT / "scripts/pictures.html").read_bytes(), "text/html; charset=utf-8")
        if path == "/static/js/core.js":  # keep the black night screen away
            code = (ROOT / "hub/app/static/js/core.js").read_text(encoding="utf-8")
            return self.reply(code.replace("night_start_hour: 22, night_end_hour: 6", "night_start_hour: 3, night_end_hour: 3").encode(), "text/javascript")
        local = {"/api/pickup": self.pickup.get_state, "/api/routine": self.routine.get_today, "/api/todos": self.todos.get_all, "/api/calendar": sample_calendar}
        if path in local:
            return self.reply(json.dumps(local[path]()).encode())
        if path.startswith("/api"):
            return self.from_hub(path)
        self.path = PAGES.get(path, self.path)
        super().do_GET()

    def from_hub(self, path: str) -> None:
        """Pass a read-only request on to the real hub, without its query, so nothing there is refreshed or changed."""
        try:
            with urllib.request.urlopen(self.hub + path, timeout=8) as res:
                data = json.loads(res.read())
        except (OSError, ValueError):
            return self.reply(b"{}", status=502)
        if path == "/api/health" and "kiosk" in data:
            data["kiosk"].update(night_start_hour=3, night_end_hour=3)
        self.reply(json.dumps(data).encode())

    def change(self) -> None:
        body = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)) or b"{}")
        kind, last = self.path.split("/")[2], self.path.split("/")[-1]
        if kind == "routine":
            refusal = None if body["done"] else self.routine.undo_refusal(last, body.get("pin", ""))
            if refusal:
                return self.reply(json.dumps({"result": refusal}).encode(), status=429 if refusal == "wait" else 403)
            self.routine.set_done(last, body["done"])
            return self.reply(b'{"result": "ok"}')
        if kind == "pickup":
            ok = self.pickup.set_done(last, body["done"])
            return self.reply(b"{}", status=200 if ok else 404)
        if kind != "todos":  # never switch or refresh anything real from here
            return self.reply(b'{"result": "failed", "message": "Not available in the preview"}', status=503)
        if self.command == "POST":
            message = self.todos.add(body["owner"], body["title"])
        elif self.command == "PATCH":
            message = self.todos.set_done(int(last), body["done"])
        else:
            message = self.todos.delete(int(last))
        self.reply(json.dumps({"result": "ok", "message": message, "todos": self.todos.get_all()}).encode())

    do_POST = do_PATCH = do_DELETE = change


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--hub", default="", help="address of a running hub to read live data from")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as tmp:
        settings = Settings(_env_file=None, todo_owners=",".join(OWNERS), todo_princess_owner="Kid", routine_parent_pin="1234",
                            pickup_file=str(ROOT / "config/pickup.example.yaml"))
        db = HubDatabase(f"{tmp}/preview.db")
        people = [{"name": n, "color": c} for n, c in zip(OWNERS, ("#facc15", "#c084fc", "#f472b6", "#34d399"))]
        Preview.hub, Preview.routine = args.hub.rstrip("/"), RoutineService(settings, db)
        Preview.pickup = PickupService(settings, db)
        Preview.todos = TodoService(settings, db, lambda: people)
        for owner, title in (("Member A", "Call the plumber"), ("Member B", "Order groceries"), ("Kid", "Draw a picture"), ("Family", "Water the plants")):
            Preview.todos.add(owner, title)
        print(f"Preview on http://localhost:{args.port}/ (Ctrl-C to stop)", flush=True)
        try:
            ThreadingHTTPServer(("127.0.0.1", args.port), Preview).serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
