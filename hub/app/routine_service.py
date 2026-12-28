"""A child's daily routine chart: which picture steps are done today. Starts fresh every local midnight."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict, Optional
from zoneinfo import ZoneInfo

from .config import Settings
from .db import HubDatabase

# (step id, label, picture in static/js/routine-art.js)
ROUTINES = (
    ("morning", "Morning", (
        ("m-potty", "Use the potty", "potty"),
        ("m-teeth", "Brush teeth", "teeth"),
        ("m-face", "Wash face", "face"),
        ("m-dressed", "Get dressed", "dressed"),
        ("m-breakfast", "Eat breakfast", "breakfast"),
        ("m-shoes", "Put on shoes", "shoes"),
    )),
    ("bedtime", "Bedtime", (
        ("b-toys", "Tidy toys", "toys"),
        ("b-bath", "Bath time", "bath"),
        ("b-pajamas", "Put on pajamas", "pajamas"),
        ("b-teeth", "Brush teeth", "teeth"),
        ("b-potty", "Use the potty", "potty"),
        ("b-story", "Story time", "story"),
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
                    {"id": sid, "label": label, "art": art, "done": sid in done} for sid, label, art in steps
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
