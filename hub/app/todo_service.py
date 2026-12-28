"""Shared family to-dos, stored in hub.db so the nightly backup covers them."""
from __future__ import annotations

from datetime import datetime, time, timezone
from typing import Any, Callable, Dict, List, Optional
from zoneinfo import ZoneInfo

from .config import Settings
from .db import HubDatabase

MAX_TITLE = 140
PALETTE = ("#38bdf8", "#fb923c", "#f472b6", "#a3e635")


class TodoError(ValueError):
    """A request that cannot be carried out; the message is safe to show."""


def _utc(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


class TodoService:
    def __init__(self, settings: Settings, db: HubDatabase, get_people: Callable[[], List[Dict[str, str]]]) -> None:
        self.settings = settings
        self.db = db
        self._get_people = get_people  # calendar owners, so colors match
        with db.session() as conn:
            conn.execute(
                "CREATE TABLE IF NOT EXISTS todos (id INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT NOT NULL,"
                " title TEXT NOT NULL, created_utc TEXT NOT NULL, done_utc TEXT)"
            )

    def owners(self) -> List[Dict[str, str]]:
        colors = {p["name"].lower(): p["color"] for p in self._get_people()}
        spare = (c for c in PALETTE if c not in colors.values())
        names = [n.strip() for n in self.settings.todo_owners.split(",") if n.strip()]
        princess = self.settings.todo_princess_owner.strip().lower()
        return [
            {"name": n, "color": colors.get(n.lower()) or next(spare, PALETTE[0]),
             "princess": bool(princess) and n.lower() == princess}
            for n in names
        ]

    def get_all(self, now: Optional[datetime] = None) -> Dict[str, Any]:
        """Open items, oldest first, then whatever was finished today; older finished items stay stored."""
        local = (now or datetime.now(timezone.utc)).astimezone(ZoneInfo(self.settings.timezone))
        midnight = _utc(datetime.combine(local.date(), time.min, tzinfo=local.tzinfo))
        with self.db.session() as conn:
            rows = conn.execute(
                "SELECT id, owner, title, done_utc FROM todos WHERE done_utc IS NULL OR done_utc >= ?"
                " ORDER BY done_utc IS NOT NULL, id",
                (midnight,),
            ).fetchall()
        return {
            "owners": [
                {**o, "items": [
                    {"id": r["id"], "title": r["title"], "done": r["done_utc"] is not None}
                    for r in rows if r["owner"].lower() == o["name"].lower()
                ]}
                for o in self.owners()
            ]
        }

    def add(self, owner: str, title: str) -> str:
        title = " ".join(title.split())
        if not title:
            raise TodoError("The to-do is empty")
        if len(title) > MAX_TITLE:
            raise TodoError(f"Keep it under {MAX_TITLE} characters")
        names = [o["name"] for o in self.owners()]
        name = next((n for n in names if n.lower() == owner.strip().lower()), None)
        if name is None:
            raise TodoError(f"Unknown person; use one of: {', '.join(names)}")
        with self.db.session() as conn:
            conn.execute(
                "INSERT INTO todos (owner, title, created_utc) VALUES (?, ?, ?)",
                (name, title, _utc(datetime.now(timezone.utc))),
            )
        return f"Added {title} for {name}"

    def set_done(self, todo_id: int, done: bool) -> str:
        with self.db.session() as conn:
            changed = conn.execute(
                "UPDATE todos SET done_utc = ? WHERE id = ?",
                (_utc(datetime.now(timezone.utc)) if done else None, todo_id),
            ).rowcount
        if not changed:
            raise TodoError("That to-do no longer exists")
        return "Done" if done else "Reopened"

    def delete(self, todo_id: int) -> str:
        with self.db.session() as conn:
            conn.execute("DELETE FROM todos WHERE id = ?", (todo_id,))
        return "Deleted"
