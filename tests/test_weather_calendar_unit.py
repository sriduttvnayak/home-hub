"""Unit tests for weather helpers and calendar parsing/deduplication."""
from __future__ import annotations

import sys
import unittest
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

HUB_DIR = Path(__file__).resolve().parents[1] / "hub"
if str(HUB_DIR) not in sys.path:
    sys.path.insert(0, str(HUB_DIR))

from app.calendar_service import (
    _deduplicate_events,
    _normalize_title,
    _parse_ics_bytes,
    _to_local_dt,
)
from app.config import CalendarSource
from app.weather_service import WMO_CODES, _deg_to_cardinal, _parse_city

PT = ZoneInfo("America/Los_Angeles")


class TestWeatherHelpers(unittest.TestCase):
    def test_deg_to_cardinal_all_sectors(self) -> None:
        cases = [
            (0, "N"), (22.4, "N"), (22.6, "NE"), (45, "NE"),
            (90, "E"), (135, "SE"), (180, "S"), (225, "SW"),
            (270, "W"), (315, "NW"), (337.5, "N"), (359, "N"), (360, "N"),
            (None, ""),
        ]
        for deg, expected in cases:
            self.assertEqual(_deg_to_cardinal(deg), expected, f"deg={deg}")

    def test_wmo_codes_have_valid_label_and_icon(self) -> None:
        allowed_icons = {"sun", "sun-cloud", "cloud", "fog", "rain", "snow", "storm"}
        self.assertGreaterEqual(len(WMO_CODES), 20)
        for code, meta in WMO_CODES.items():
            self.assertIsInstance(code, int)
            self.assertTrue(meta["label"])
            self.assertIn(meta["icon"], allowed_icons)

    def test_parse_city_hourly_gusts_48h_excludes_past_and_caps_at_48(self) -> None:
        now = datetime.now(PT).replace(minute=0, second=0, microsecond=0)
        # 2 past hours (with a 40 mph gust) + 52 upcoming hours
        times = [(now + timedelta(hours=offset)).strftime("%Y-%m-%dT%H:00") for offset in range(-2, 52)]
        gusts = [40.0, 38.0] + [10.0 + (i % 20) for i in range(52)]
        city = _parse_city(
            {
                "daily": {"time": [now.strftime("%Y-%m-%d")], "temperature_2m_max": [65], "temperature_2m_min": [50]},
                "hourly": {
                    "time": times,
                    "temperature_2m": [60] * len(times),
                    "weather_code": [0] * len(times),
                    "precipitation_probability": [0] * len(times),
                    "uv_index": [1.0] * len(times),
                    "wind_speed_10m": [8.0] * len(times),
                    "wind_gusts_10m": gusts,
                },
            },
            "America/Los_Angeles",
        )
        g48 = city["hourly_gusts_48h"]
        self.assertEqual(len(g48), 48)
        self.assertEqual(g48[0]["time"], now.strftime("%Y-%m-%dT%H:00"))
        self.assertEqual(g48[0]["gust"], 10.0)
        self.assertTrue(all(item["gust"] < 38.0 for item in g48))


class TestCalendarHelpers(unittest.TestCase):
    def test_dedup_normalizes_titles_and_merges_shared(self) -> None:
        self.assertEqual(_normalize_title("  Dentist   Visit \t"), "dentist visit")
        self.assertEqual(_normalize_title(""), "")
        self.assertEqual(_normalize_title("FAMILY DINNER"), "family dinner")

        raw = [
            {"title": "Dinner", "date": "2026-12-26", "start_iso": "2026-12-26T18:00:00-08:00", "end_iso": "2026-12-26T19:00:00-08:00", "all_day": False, "location": "", "owner": "A", "color": "#111"},
            {"title": " dinner ", "date": "2026-12-26", "start_iso": "2026-12-26T18:00:00-08:00", "end_iso": "2026-12-26T19:00:00-08:00", "all_day": False, "location": "Home", "owner": "B", "color": "#222"},
            {"title": "Dinner", "date": "2026-12-27", "start_iso": "2026-12-27T18:00:00-08:00", "end_iso": "2026-12-27T19:00:00-08:00", "all_day": False, "location": "", "owner": "A", "color": "#111"},
        ]
        deduped = _deduplicate_events(raw)
        self.assertEqual(len(deduped), 2)
        owners = [o["name"] for o in deduped[0]["owners"]]
        self.assertEqual(sorted(owners), ["A", "B"])

    def test_local_time_conversion_and_dst(self) -> None:
        dt_naive, all_day = _to_local_dt(datetime(2026, 6, 15, 9, 30), PT)
        self.assertFalse(all_day)
        self.assertEqual(dt_naive.tzinfo, PT)
        self.assertEqual(dt_naive.hour, 9)

        dt_utc, all_day = _to_local_dt(datetime(2026, 6, 15, 17, 0, tzinfo=timezone.utc), PT)
        self.assertFalse(all_day)
        self.assertEqual(dt_utc.hour, 10)  # PDT (UTC-7)

        dt_date, all_day = _to_local_dt(date(2026, 6, 15), PT)
        self.assertTrue(all_day)
        self.assertEqual(dt_date.hour, 0)

        with self.assertRaises(ValueError):
            _to_local_dt("2026-06-15", PT)

        # Winter UTC -> PST (UTC-8)
        winter_utc = datetime(2026, 12, 26, 20, 0, tzinfo=timezone.utc)
        pst, _ = _to_local_dt(winter_utc, ZoneInfo("America/Los_Angeles"))
        self.assertEqual(pst.hour, 12)
        self.assertEqual(pst.utcoffset().total_seconds(), -8 * 3600)

        # Summer UTC -> PDT (UTC-7)
        summer_utc = datetime(2026, 7, 15, 20, 0, tzinfo=timezone.utc)
        pdt, _ = _to_local_dt(summer_utc, ZoneInfo("America/Los_Angeles"))
        self.assertEqual(pdt.hour, 13)
        self.assertEqual(pdt.utcoffset().total_seconds(), -7 * 3600)

        # Half-hour offset timezone: Asia/Kolkata (UTC+5:30)
        ist, _ = _to_local_dt(winter_utc, ZoneInfo("Asia/Kolkata"))
        self.assertEqual((ist.hour, ist.minute), (1, 30))

    def test_parse_ics_recurring_and_missing_dtend(self) -> None:
        ics = b"""BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Test//EN
BEGIN:VEVENT
UID:weekly-1
SUMMARY:Trash Pickup
DTSTART:20261201T070000
RRULE:FREQ=WEEKLY;COUNT=4
END:VEVENT
END:VCALENDAR"""
        src = CalendarSource(id="home", name="Home", owner="Family", color="#38bdf8", url="https://x")
        events = _parse_ics_bytes(
            ics,
            src,
            datetime(2026, 12, 1, 0, 0, tzinfo=PT),
            datetime(2026, 12, 20, 23, 59, tzinfo=PT),
            PT,
        )
        self.assertEqual(len(events), 3)  # Dec 1, Dec 8, Dec 15
        for ev in events:
            self.assertEqual(ev["title"], "Trash Pickup")
            self.assertFalse(ev["all_day"])
            # recurring_ical_events preserves omitted DTEND as a valid timestamp >= DTSTART
            self.assertTrue(ev["end_iso"])
            self.assertGreaterEqual(ev["end_iso"], ev["start_iso"])

        ics = b"""BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Test//EN
BEGIN:VEVENT
UID:allday-1
SUMMARY:School Closed
DTSTART;VALUE=DATE:20261210
END:VEVENT
END:VCALENDAR"""
        src = CalendarSource(id="school", name="School", owner="Kids", color="#fbbf24", url="https://x")
        events = _parse_ics_bytes(
            ics,
            src,
            datetime(2026, 12, 9, 0, 0, tzinfo=PT),
            datetime(2026, 12, 12, 23, 59, tzinfo=PT),
            PT,
        )
        self.assertEqual(len(events), 1)
        self.assertTrue(events[0]["all_day"])
        self.assertEqual(events[0]["date"], "2026-12-10")


if __name__ == "__main__":
    unittest.main()
