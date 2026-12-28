"""A child's daily routine chart: which picture steps are done today. Starts fresh every local midnight."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict, Optional
from zoneinfo import ZoneInfo

from .config import Settings
from .db import HubDatabase

# (step id, label, emoji); the part of the id after "m-"/"b-" picks the 3D model in static/js/routine-models.js
# (unless the full id has its own there),
# and the emoji shows until that loads or where 3D is not available
ROUTINES = (
    ("morning", "☀️ Morning", (
        ("m-potty", "Use the potty", "🚽"),
        ("m-teeth", "Brush teeth", "🪥"),
        ("m-hair", "Comb hair", "🪮"),
        ("m-dressed", "Get dressed", "👗"),
        ("m-breakfast", "Eat breakfast", "🥣"),
        ("m-milk", "Drink milk", "🥛"),
        ("m-sunscreen", "Put on sunscreen", "🧴"),
        ("m-shoes", "Put on shoes", "👟"),
    )),
    ("bedtime", "🌙 Bedtime", (
        ("b-toys", "Tidy toys", "🧸"),
        ("b-bath", "Bath time", "🛁"),
        ("b-pajamas", "Put on pajamas", "👚🌙"),
        ("b-milk", "Drink milk", "🥛"),
        ("b-teeth", "Brush teeth", "🪥"),
        ("b-potty", "Use the potty", "🚽"),
        ("b-story", "Story time", "📖"),
    )),
)
STEP_IDS = {step[0] for _, _, steps in ROUTINES for step in steps}


class RoutineService:
    def __init__(self, settings: Settings, db: HubDatabase) -> None:
        self.settings = settings
        self.db = db
        with db.session() as conn:
            conn.execute(
                "CREATE TABLE IF NOT EXISTS routine_done (day TEXT NOT NULL, step TEXT NOT NULL, PRIMARY KEY (day, step))"
            )

    def _today(self, now: Optional[datetime]) -> str:
        return (now or datetime.now(timezone.utc)).astimezone(ZoneInfo(self.settings.timezone)).date().isoformat()

    def get_today(self, now: Optional[datetime] = None) -> Dict[str, Any]:
        with self.db.session() as conn:
            rows = conn.execute("SELECT step FROM routine_done WHERE day = ?", (self._today(now),)).fetchall()
        done = {r["step"] for r in rows}
        return {
            "routines": [
                {"id": rid, "title": title, "steps": [
                    {"id": sid, "label": label, "emoji": emoji, "done": sid in done} for sid, label, emoji in steps
                ]}
                for rid, title, steps in ROUTINES
            ]
        }

    def set_done(self, step: str, done: bool, now: Optional[datetime] = None) -> bool:
        """False if there is no such step."""
        if step not in STEP_IDS:
            return False
        today = self._today(now)
        with self.db.session() as conn:
            conn.execute("DELETE FROM routine_done WHERE day < ?", (today,))  # only today is ever shown
            if done:
                conn.execute("INSERT OR IGNORE INTO routine_done (day, step) VALUES (?, ?)", (today, step))
            else:
                conn.execute("DELETE FROM routine_done WHERE day = ? AND step = ?", (today, step))
        return True
