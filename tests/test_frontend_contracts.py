"""Static contract tests for modular ES modules, CSS stylesheets, and power invariants."""
from __future__ import annotations

import re
import unittest
from pathlib import Path

STATIC_DIR = Path(__file__).resolve().parents[1] / "hub" / "app" / "static"


class TestFrontendContracts(unittest.TestCase):
    def test_index_html_asset_references_exist(self) -> None:
        html = (STATIC_DIR / "index.html").read_text(encoding="utf-8")
        refs = re.findall(r'(?:href|src)="/static/([^"]+)"', html)
        self.assertGreaterEqual(len(refs), 5)
        for rel in refs:
            self.assertTrue((STATIC_DIR / rel).exists(), f"Missing asset referenced by index.html: {rel}")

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

    def test_power_saving_invariants_in_js(self) -> None:
        app_js = (STATIC_DIR / "js/app.js").read_text(encoding="utf-8")
        self.assertIn("setInterval(tickClock, 60000)", app_js)
        self.assertNotIn("setInterval(tickClock, 1000)", app_js)

        around_js = (STATIC_DIR / "js/around.js").read_text(encoding="utf-8")
        self.assertIn('iframe.src = "about:blank"', around_js)
        self.assertIn("state.windyPlaying", around_js)

        ops_js = (STATIC_DIR / "js/ops.js").read_text(encoding="utf-8")
        for lbl in ('"LO"', '"ME"', '"HI"', "Key Expired", "expiring_soon"):
            self.assertIn(lbl, ops_js)

        # Minimalist pass upgrades: micro-dot legend + borderless inner tiles
        html = (STATIC_DIR / "index.html").read_text(encoding="utf-8")
        self.assertIn(">UV</span>", html)
        around_css = (STATIC_DIR / "css/around.css").read_text(encoding="utf-8")
        self.assertIn("width: 6px;", around_css)
        self.assertIn("height: 6px;", around_css)
        family_css = (STATIC_DIR / "css/family.css").read_text(encoding="utf-8")
        self.assertNotIn("border: 1px solid rgba(255, 255, 255, 0.06);", family_css)


if __name__ == "__main__":
    unittest.main()
