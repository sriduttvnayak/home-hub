"""Static contract tests for modular ES modules, CSS stylesheets, and power invariants."""
from __future__ import annotations

import re
import unittest
from pathlib import Path

STATIC_DIR = Path(__file__).resolve().parents[1] / "hub" / "app" / "static"


class TestFrontendContracts(unittest.TestCase):
    def test_works_offline_and_on_ipad_safari(self) -> None:
        html = (STATIC_DIR / "index.html").read_text(encoding="utf-8")
        refs = re.findall(r'(?:href|src)="/static/([^"]+)"', html)
        self.assertGreaterEqual(len(refs), 5)
        for rel in refs:
            self.assertTrue((STATIC_DIR / rel).exists(), f"Missing asset referenced by index.html: {rel}")

        html = (STATIC_DIR / "index.html").read_text(encoding="utf-8")
        ext_refs = re.findall(r'(?:href|src)="(https?://[^"]+)"', html, flags=re.IGNORECASE)
        self.assertEqual(ext_refs, [], f"External CDN assets violate zero-CDN invariant: {ext_refs}")

        html = (STATIC_DIR / "index.html").read_text(encoding="utf-8")
        for marker in (
            'viewport-fit=cover',
            'name="apple-mobile-web-app-capable" content="yes"',
            'name="apple-mobile-web-app-status-bar-style"',
            'rel="manifest" href="/manifest.json"',
        ):
            self.assertIn(marker, html, f"Missing iPadOS PWA meta tag: {marker}")

        base_css = (STATIC_DIR / "css/base.css").read_text(encoding="utf-8")
        self.assertIn("height: 100vh;", base_css)
        self.assertIn("height: 100dvh;", base_css)
        self.assertIn("-webkit-font-smoothing: antialiased;", base_css)
        self.assertIn("-webkit-tap-highlight-color: transparent;", base_css)

    def test_es_module_imports_match_exports(self) -> None:
        js_dir = STATIC_DIR / "js"
        exports_map = {}
        for p in sorted(js_dir.glob("*.js")):
            txt = p.read_text(encoding="utf-8")
            ex = set()
            for m in re.finditer(r"export\s*\{([^}]+)\}", txt):
                for tok in m.group(1).split(","):
                    t = tok.strip()
                    if t:
                        ex.add(t)
            exports_map[p.name] = ex

        self.assertIn("app.js", exports_map)
        for p in sorted(js_dir.glob("*.js")):
            txt = p.read_text(encoding="utf-8")
            for m in re.finditer(r'import\s*\{([^}]+)\}\s*from\s*"\.\/([^"]+)"', txt):
                syms = [t.strip() for t in m.group(1).split(",") if t.strip()]
                target = m.group(2)
                self.assertIn(target, exports_map, f"{p.name} imports missing module {target}")
                missing = [s for s in syms if s not in exports_map[target]]
                self.assertEqual(missing, [], f"{p.name} imports missing symbols {missing} from {target}")

    def test_css_balanced_and_no_infinite_animations(self) -> None:
        css_dir = STATIC_DIR / "css"
        files = sorted(css_dir.glob("*.css"))
        self.assertEqual([f.name for f in files], ["around.css", "base.css", "family.css", "ops.css", "routine.css", "todo.css"])
        for p in files:
            txt = p.read_text(encoding="utf-8")
            self.assertEqual(txt.count("{"), txt.count("}"), f"Unbalanced braces in {p.name}")
            self.assertNotIn("@keyframes", txt, f"@keyframes forbidden for iPad power budget: {p.name}")

    def test_power_and_design_markers(self) -> None:
        app_js = (STATIC_DIR / "js/app.js").read_text(encoding="utf-8")
        self.assertIn("setInterval(tickClock, 60000)", app_js)
        self.assertNotIn("setInterval(tickClock, 1000)", app_js)

        around_js = (STATIC_DIR / "js/around.js").read_text(encoding="utf-8")
        self.assertIn('iframe.src = "about:blank"', around_js)
        self.assertIn("state.windyPlaying", around_js)
        self.assertIn("WINDY_MIN_GUST_MPH = 25", around_js)

        house_js = (STATIC_DIR / "js/house3d.js").read_text(encoding="utf-8")
        self.assertIn("animated = false", house_js)
        self.assertIn("function setAnimated(", house_js)

        ops_js = (STATIC_DIR / "js/ops.js").read_text(encoding="utf-8")
        for lbl in ('"LO"', '"ME"', '"HI"', "Key Expired", "expiring_soon"):
            self.assertIn(lbl, ops_js)

        # Minimalist pass upgrades: micro-dot legend + borderless inner tiles
        html = (STATIC_DIR / "index.html").read_text(encoding="utf-8")
        self.assertIn(">UV</span>", html)
        around_css = (STATIC_DIR / "css/around.css").read_text(encoding="utf-8")
        self.assertIn("width: 6px;", around_css)
        self.assertIn("height: 6px;", around_css)
        self.assertIn("grid-template-rows: minmax(0, 1.32fr) minmax(0, 1fr);", around_css)
        js = "\n".join(p.read_text(encoding="utf-8") for p in sorted((STATIC_DIR / "js").glob("*.js")))
        for marker in ("getMoonPhaseInfo", "renderMoonSvg", "WxGrad_rain", "WxGrad_fog", "TBD · Placeholder", "function escapeHtml("):
            self.assertIn(marker, js)
        family_css = (STATIC_DIR / "css/family.css").read_text(encoding="utf-8")
        self.assertNotIn("border: 1px solid rgba(255, 255, 255, 0.06);", family_css)

        chart_js = (STATIC_DIR / "js/weather-chart.js").read_text(encoding="utf-8")
        self.assertIn('paint-order="stroke"', chart_js)
        self.assertIn("const showUvLayer = peakUv >= 1;", chart_js)
        self.assertIn("activeRuns", chart_js)          # trimmed flat 0 UV baseline overnight
        self.assertIn("temps.indexOf(peakTemp)", chart_js)  # de-duplicated High label
        self.assertIn("temps.indexOf(minTemp)", chart_js)   # de-duplicated Low label
        self.assertIn('stroke-width="1.6"', chart_js)       # thinner minimalist UV curve


if __name__ == "__main__":
    unittest.main()
