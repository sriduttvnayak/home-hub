"""Usability & accessibility tests for ARIA semantics, touch targets, and minimalist chart readability."""
from __future__ import annotations

import re
import shutil
import unittest
from pathlib import Path

from test_freshness_regression import _run_frontend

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


@unittest.skipUnless(shutil.which("node"), "node not installed")
class TestTrashPickup(unittest.TestCase):
    def test_cards_show_only_when_useful(self) -> None:
        out = _run_frontend("""
          const { pickupHtml } = await import("./pickup.js");
          const on = (day, hour, minute = 0) => new RealDate(2027, 0, day, hour, minute); // 5 Jan 2027 is a Tuesday
          const schedule = { pickup: { day: 3, hour: 9, title: "A & <b>" }, nudges: [
            { day: 2, hour: 16, title: "Bins", text: "" }, { day: 6, hour: 0, title: "Bins", text: "" }] };
          const kind = (day, now, more) => {
            const html = pickupHtml(day, now, "k", { ...schedule, ...more });
            return html.includes("Undo") ? "undo" : html.includes("is-nudge") ? "nudge" : html ? "pickup" : "";
          };
          out.times = [[5, 5, 15, 59], [5, 5, 16], [9, 9, 0], [5, 4, 18], [6, 5, 9], [6, 6, 8, 59], [6, 6, 9], [7, 7, 18]]
            .map(([day, today, h, m = 0]) => kind(on(day, 12), on(today, h, m)));
          out.done = [6, 5].map((d) => kind(on(d, 12), on(5, 18), { done: ["k"] }));
          out.undo = kind(on(5, 12), on(5, 18), { done: ["k"], undo: "k" });
          out.other = kind(on(5, 12), on(5, 18), { done: ["other"] });
          out.unset = pickupHtml(on(6, 12), on(5, 18), "k", {});
          const html = pickupHtml(on(6, 12), on(5, 18), "k", schedule);
          out.safe = html.includes("A &amp; &lt;b&gt;") && html.includes("Pickup at 9 AM");
        """)
        self.assertEqual(out, {
            "times": ["", "nudge", "nudge", "", "pickup", "pickup", "", ""],
            "done": ["", ""], "undo": "undo", "other": "nudge", "unset": "", "safe": True,
        })


if __name__ == "__main__":
    unittest.main()
