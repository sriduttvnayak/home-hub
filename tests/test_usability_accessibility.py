"""Usability & accessibility tests for ARIA semantics, touch targets, and minimalist chart readability."""
from __future__ import annotations

import re
import unittest
from pathlib import Path

STATIC_DIR = Path(__file__).resolve().parents[1] / "hub" / "app" / "static"


class TestUsabilityAndAccessibility(unittest.TestCase):
    def _html(self) -> str:
        return (STATIC_DIR / "index.html").read_text(encoding="utf-8")

    def test_every_button_has_visible_text_or_aria_label(self) -> None:
        html = self._html()
        buttons = re.findall(r"<button([^>]*)>(.*?)</button>", html, flags=re.DOTALL | re.IGNORECASE)
        self.assertGreaterEqual(len(buttons), 10)
        for attrs, inner in buttons:
            plain = re.sub(r"<[^>]+>", "", inner).strip()
            has_aria = "aria-label=" in attrs
            self.assertTrue(plain or has_aria, f"Unlabeled button found: attrs={attrs!r}")

    def test_roles_alerts_and_frame_titles(self) -> None:
        html = self._html()
        self.assertIn('role="tablist"', html)
        self.assertGreaterEqual(html.count('role="tab"'), 3)
        self.assertGreaterEqual(html.count('role="tabpanel"'), 3)
        self.assertIn('aria-selected="true"', html)

        html = self._html()
        self.assertIn('role="alert"', html)
        self.assertIn('aria-label="Wake Display"', html)

        html = self._html()
        iframes = re.findall(r"<iframe([^>]*)>", html, flags=re.DOTALL | re.IGNORECASE)
        self.assertGreaterEqual(len(iframes), 1)
        for attrs in iframes:
            m = re.search(r'title="([^"]+)"', attrs)
            self.assertIsNotNone(m, f"Iframe missing title attribute: {attrs!r}")
            self.assertGreater(len(m.group(1).strip()), 3)

    def test_touch_target_minimum_sizes_in_base_css(self) -> None:
        css = (STATIC_DIR / "css/base.css").read_text(encoding="utf-8")
        for selector, min_px in ((".tab-btn", 40), (".icon-btn", 40), (".chip", 36)):
            m = re.search(rf"{re.escape(selector)}\s*\{{([^}}]+)\}}", css)
            self.assertIsNotNone(m, f"Missing CSS rule for {selector}")
            hm = re.search(r"(?:min-)?height:\s*(\d+)px", m.group(1))
            self.assertIsNotNone(hm, f"Missing height for {selector}")
            self.assertGreaterEqual(int(hm.group(1)), min_px, f"{selector} too small for touch")


if __name__ == "__main__":
    unittest.main()
