"""A child's daily routine chart: which picture steps are done today. Starts fresh every local midnight."""
from __future__ import annotations

import hmac
import logging
import re
import threading
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional
from zoneinfo import ZoneInfo

from .config import Settings
from .db import HubDatabase

logger = logging.getLogger(__name__)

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
        ("b-dinner", "Eat dinner", "🍝"),
        ("b-toys", "Tidy toys", "🧸"),
        ("b-bath", "Bath time", "🛁"),
        ("b-pajamas", "Put on pajamas", "👚🌙"),
        ("b-milk", "Drink milk", "🥛"),
        ("b-teeth", "Brush teeth", "🪥"),
        ("b-potty", "Use the potty", "🚽"),
        ("b-story", "Story time", "📖"),
    )),
)
BEDTIME_FROM_HOUR = 14  # the chart shows Morning from midnight until this local hour, then Bedtime
LOCK_S = 15 * 60  # a finished step cannot be tapped again for this long, so the chart does not become a toy
MAX_WRONG_PINS = 5
PIN_WAIT_S = 5 * 60  # after that many wrong PINs in a row
STEP_IDS = {step[0] for _, _, steps in ROUTINES for step in steps}


class RoutineService:
    def __init__(self, settings: Settings, db: HubDatabase) -> None:
        self.settings = settings
        self.db = db
        self._pin = settings.routine_parent_pin.strip()
        if self._pin and not re.fullmatch(r"[0-9]{4}", self._pin):
            logger.warning("ROUTINE_PARENT_PIN must be exactly 4 digits; until it is, locked steps cannot be undone early")
        self._pin_guard = threading.Lock()
        self._wrong_pins = 0
        self._pin_wait_until = 0.0
        with db.session() as conn:
            conn.execute(
                "CREATE TABLE IF NOT EXISTS routine_done (day TEXT NOT NULL, step TEXT NOT NULL, PRIMARY KEY (day, step))"
            )
            if "done_at" not in {r["name"] for r in conn.execute("PRAGMA table_info(routine_done)")}:
                conn.execute("ALTER TABLE routine_done ADD COLUMN done_at INTEGER NOT NULL DEFAULT 0")  # UTC seconds

    def _today(self, now: Optional[datetime]) -> str:
        return (now or datetime.now(timezone.utc)).astimezone(ZoneInfo(self.settings.timezone)).date().isoformat()

    def _showing(self, now: datetime) -> Dict[str, Any]:
        """Which routine fits the time of day, and the seconds until the other one takes over."""
        local = now.astimezone(ZoneInfo(self.settings.timezone))
        morning = local.hour < BEDTIME_FROM_HOUR
        midnight = local.replace(hour=0, minute=0, second=0, microsecond=0)
        switch = midnight.replace(hour=BEDTIME_FROM_HOUR) if morning else midnight + timedelta(days=1)
        return {"show": "morning" if morning else "bedtime", "switch_s": max(1, int(switch.timestamp() - now.timestamp()) + 1)}

    def get_today(self, now: Optional[datetime] = None) -> Dict[str, Any]:
        """Locks are sent as seconds left, so a screen whose clock is off still unlocks on time."""
        now = now or datetime.now(timezone.utc)
        with self.db.session() as conn:
            rows = conn.execute("SELECT step, done_at FROM routine_done WHERE day = ?", (self._today(now),)).fetchall()
        locked = {r["step"]: min(LOCK_S, max(0, r["done_at"] + LOCK_S - int(now.timestamp()))) for r in rows}
        return {
            "lock_s": LOCK_S,
            "needs_pin": bool(self._pin),
            **self._showing(now),
            "routines": [
                {"id": rid, "title": title, "steps": [
                    {"id": sid, "label": label, "emoji": emoji, "done": sid in locked,
                     "locked_s": locked.get(sid, 0)} for sid, label, emoji in steps
                ]}
                for rid, title, steps in ROUTINES
            ]
        }

    def undo_refusal(self, step: str, pin: str = "", now: Optional[datetime] = None) -> Optional[str]:
        """Why this step may not be undone now: "wrong_pin", "wait" (too many wrong ones), or None if it may."""
        now = now or datetime.now(timezone.utc)
        steps = [s for r in self.get_today(now)["routines"] for s in r["steps"]]
        if not self._pin or not any(s["id"] == step and s["locked_s"] for s in steps):
            return None
        with self._pin_guard:
            if now.timestamp() < self._pin_wait_until:
                return "wait"
            if re.fullmatch(r"[0-9]{4}", self._pin) and hmac.compare_digest(pin.encode(), self._pin.encode()):
                self._wrong_pins = 0
                return None
            if pin:
                self._wrong_pins += 1
            if self._wrong_pins >= MAX_WRONG_PINS:
                self._wrong_pins, self._pin_wait_until = 0, now.timestamp() + PIN_WAIT_S
                return "wait"
            return "wrong_pin"

    def set_done(self, step: str, done: bool, now: Optional[datetime] = None) -> bool:
        """False if there is no such step."""
        if step not in STEP_IDS:
            return False
        now = now or datetime.now(timezone.utc)
        today = self._today(now)
        with self.db.session() as conn:
            conn.execute("DELETE FROM routine_done WHERE day < ?", (today,))  # only today is ever shown
            if done:
                conn.execute(
                    "INSERT OR IGNORE INTO routine_done (day, step, done_at) VALUES (?, ?, ?)", (today, step, int(now.timestamp()))
                )
            else:
                conn.execute("DELETE FROM routine_done WHERE day = ? AND step = ?", (today, step))
        return True
