"""Compatibility tests for iPadOS Safari PWA, zero-CDN offline LAN mode, and multi-timezone DST."""
from __future__ import annotations

import re
import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

HUB_DIR = Path(__file__).resolve().parents[1] / "hub"
STATIC_DIR = HUB_DIR / "app" / "static"
if str(HUB_DIR) not in sys.path:
    sys.path.insert(0, str(HUB_DIR))

from app.calendar_service import _to_local_dt


class TestCompatibility(unittest.TestCase):
    def test_zero_external_cdn_assets_in_index_html(self) -> None:
        html = (STATIC_DIR / "index.html").read_text(encoding="utf-8")
        ext_refs = re.findall(r'(?:href|src)="(https?://[^"]+)"', html, flags=re.IGNORECASE)
        self.assertEqual(ext_refs, [], f"External CDN assets violate zero-CDN invariant: {ext_refs}")

    def test_ipados_pwa_meta_tags_present(self) -> None:
        html = (STATIC_DIR / "index.html").read_text(encoding="utf-8")
        for marker in (
            'viewport-fit=cover',
            'name="apple-mobile-web-app-capable" content="yes"',
            'name="apple-mobile-web-app-status-bar-style"',
            'rel="manifest" href="/manifest.json"',
        ):
            self.assertIn(marker, html, f"Missing iPadOS PWA meta tag: {marker}")

    def test_safari_viewport_and_webkit_css_compat(self) -> None:
        base_css = (STATIC_DIR / "css/base.css").read_text(encoding="utf-8")
        self.assertIn("height: 100vh;", base_css)
        self.assertIn("height: 100dvh;", base_css)
        self.assertIn("-webkit-font-smoothing: antialiased;", base_css)
        self.assertIn("-webkit-tap-highlight-color: transparent;", base_css)

    def test_timezone_and_dst_conversion_compatibility(self) -> None:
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


if __name__ == "__main__":
    unittest.main()
