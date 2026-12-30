"""Tests: the trash pickup cards (schedule, checking off and API)."""
from __future__ import annotations

import asyncio
import sys
import tempfile
import unittest
from datetime import datetime
from pathlib import Path
from unittest.mock import AsyncMock, patch
from zoneinfo import ZoneInfo

HUB_DIR = Path(__file__).resolve().parents[1] / "hub"
if str(HUB_DIR) not in sys.path:
    sys.path.insert(0, str(HUB_DIR))

from app import main
from app.config import Settings
from app.db import HubDatabase
from app.pickup_service import PickupService

PT = ZoneInfo("America/Los_Angeles")
NOW = datetime(2027, 1, 5, 18, tzinfo=PT)


class TestPickup(unittest.TestCase):
    def setUp(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = str(Path(tmp.name) / "hub.db")
        self.svc = self._service()

    def _service(self) -> PickupService:
        return PickupService(Settings(_env_file=None, timezone="America/Los_Angeles", pickup_file=self.path + ".yaml"), HubDatabase(self.path))

    def test_checked_days_survive_a_restart_and_can_be_undone(self) -> None:
        for _ in range(2):
            self.assertTrue(self.svc.set_done("2027-01-05", True, now=NOW))
        self.svc.set_done("2027-01-06", True, now=NOW)
        self.svc = self._service()
        self.assertEqual(self.svc.get_state(now=NOW)["done"], ["2027-01-05", "2027-01-06"])
        self.svc.set_done("2027-01-05", False, now=NOW)
        self.assertEqual(self.svc.get_state(now=NOW)["done"], ["2027-01-06"])

    def test_next_week_starts_unchecked(self) -> None:
        self.svc.set_done("2027-01-06", True, now=NOW)
        self.assertEqual(self.svc.get_state(now=datetime(2027, 1, 7, 0, 1, tzinfo=PT))["done"], [])

    def test_schedule_comes_from_the_private_file(self) -> None:
        self.assertEqual(self.svc.get_state(now=NOW), {"done": [], "pickup": None, "nudges": []})  # no file, no cards
        example = Path(__file__).resolve().parents[1] / "config/pickup.example.yaml"
        self.svc.file.write_text(example.read_text(encoding="utf-8"), encoding="utf-8")
        state = self.svc.get_state(now=NOW)
        self.assertEqual((state["pickup"]["day"], state["pickup"]["hour"]), (3, 9))
        self.assertEqual([(n["day"], n["hour"]) for n in state["nudges"]], [(2, 16)])

    def test_mistakes_in_the_file_are_skipped(self) -> None:
        for text in ("pickup: {day: [", "- 1", "pickup: {day: noday, hour: 7}\nnudges: 3",
                     "pickup: {day: wed, hour: 24}\nnudges: [5, {day: tue, from_hour: x}]"):
            self.svc.file.write_text(text, encoding="utf-8")
            self.assertEqual(self.svc.get_state(now=NOW), {"done": [], "pickup": None, "nudges": []}, text)

    def test_other_days_are_refused(self) -> None:
        for day in ("2027-01-04", "2027-01-13", "someday", ""):
            self.assertFalse(self.svc.set_done(day, True, now=NOW), day)

    def test_api_saves_and_tells_every_screen(self) -> None:
        day = datetime.now(PT).date().isoformat()
        with patch.object(main, "pickup_service", self.svc), \
             patch.object(main.ws_manager, "broadcast", AsyncMock()) as broadcast:
            reply = asyncio.run(main.api_pickup_update(day, main.PickupUpdate(done=True)))
            self.assertEqual(reply["pickup"], {"done": [day], "pickup": None, "nudges": []})
            broadcast.assert_awaited_once_with({"type": "pickup_update", "data": {"done": [day], "pickup": None, "nudges": []}})
            self.assertEqual(asyncio.run(main.api_pickup_update("nope", main.PickupUpdate(done=True))).status_code, 404)


if __name__ == "__main__":
    unittest.main()
