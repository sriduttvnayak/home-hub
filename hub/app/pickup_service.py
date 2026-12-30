"""Trash pickup cards on the calendar: the schedule in config/pickup.yaml, and which cards were checked off, by date."""
from __future__ import annotations

import logging
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any, Dict, List, Optional
from zoneinfo import ZoneInfo

from .config import Settings
from .db import HubDatabase
from .yaml_cache import load_yaml_cached

logger = logging.getLogger("hub.pickup")

DAYS_AHEAD = 7
WEEKDAYS = ("sun", "mon", "tue", "wed", "thu", "fri", "sat")  # numbered as in JavaScript


def _card(raw: Any, hour_key: str) -> Optional[Dict[str, Any]]:
    """One card of pickup.yaml, or None if its day or hour makes no sense."""
    if not isinstance(raw, dict):
        return None
    day, hour = str(raw.get("day") or "").strip().lower()[:3], raw.get(hour_key, 0)
    if day not in WEEKDAYS or type(hour) is not int or not 0 <= hour <= 23:
        return None
    return {"day": WEEKDAYS.index(day), "hour": hour, "title": str(raw.get("title") or "Trash pickup"),
            "text": str(raw.get("text") or "")}


class PickupService:
    def __init__(self, settings: Settings, db: HubDatabase) -> None:
        self.db = db
        self.file = Path(settings.pickup_file)
        self.tz = ZoneInfo(settings.timezone)
        with db.session() as conn:
            conn.execute("CREATE TABLE IF NOT EXISTS pickup_done (day TEXT PRIMARY KEY)")

    def _today(self, now: Optional[datetime]) -> date:
        return (now or datetime.now(self.tz)).astimezone(self.tz).date()

    def _schedule(self) -> Dict[str, Any]:
        try:
            raw = load_yaml_cached(self.file)
        except FileNotFoundError:
            raw = None
        except Exception as exc:
            logger.warning("Ignoring pickup.yaml (%s)", type(exc).__name__)
            raw = None
        raw = raw if isinstance(raw, dict) else {}
        nudges = raw.get("nudges") if isinstance(raw.get("nudges"), list) else []
        cards: List[Optional[Dict[str, Any]]] = [_card(n, "from_hour") for n in nudges]
        return {"pickup": _card(raw.get("pickup"), "hour"), "nudges": [c for c in cards if c]}

    def get_state(self, now: Optional[datetime] = None) -> Dict[str, Any]:
        with self.db.session() as conn:
            rows = conn.execute("SELECT day FROM pickup_done WHERE day >= ? ORDER BY day", (self._today(now).isoformat(),))
            return {"done": [r["day"] for r in rows.fetchall()], **self._schedule()}

    def set_done(self, day: str, done: bool, now: Optional[datetime] = None) -> bool:
        """False if `day` is not a date from today to a week ahead."""
        today = self._today(now)
        try:
            when = date.fromisoformat(day)
        except ValueError:
            return False
        if not today <= when <= today + timedelta(days=DAYS_AHEAD):
            return False
        with self.db.session() as conn:
            conn.execute("DELETE FROM pickup_done WHERE day < ?", (today.isoformat(),))
            if done:
                conn.execute("INSERT OR IGNORE INTO pickup_done (day) VALUES (?)", (when.isoformat(),))
            else:
                conn.execute("DELETE FROM pickup_done WHERE day = ?", (when.isoformat(),))
        return True
