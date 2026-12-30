"""System & End-to-End (E2E) tests covering full HTTP, WebSocket, DB, and UI asset flows."""
from __future__ import annotations

import json
import re
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

HUB_DIR = Path(__file__).resolve().parents[1] / "hub"
if str(HUB_DIR) not in sys.path:
    sys.path.insert(0, str(HUB_DIR))

from fastapi.testclient import TestClient

import app.main as hub_main
from app.db import HubDatabase


class TestSystemAndE2E(unittest.TestCase):
    def test_e2e_dashboard_boot_and_all_assets_served(self) -> None:
        client = TestClient(hub_main.app)
        root = client.get("/")
        self.assertEqual(root.status_code, 200)
        self.assertIn("text/html", root.headers.get("content-type", ""))
        self.assertIn("no-store", root.headers.get("cache-control", ""))

        manifest = client.get("/manifest.json")
        self.assertEqual(manifest.status_code, 200)
        self.assertIn("name", manifest.json())

        refs = re.findall(r'(?:href|src)="(/static/[^"]+)"', root.text)
        self.assertGreaterEqual(len(refs), 5)
        all_assets = set(refs) | {
            "/static/js/core.js",
            "/static/js/weather-chart.js",
            "/static/js/around.js",
            "/static/js/family.js",
            "/static/js/ops.js",
            "/static/js/devices.js",
        }
        for path in sorted(all_assets):
            r = client.get(path)
            self.assertEqual(r.status_code, 200, f"Asset failed: {path}")
            self.assertIn("no-store", r.headers.get("cache-control", ""))
            if path.endswith(".css"):
                self.assertIn("css", r.headers.get("content-type", ""))
            elif path.endswith(".js"):
                self.assertIn("javascript", r.headers.get("content-type", ""))

        vendor = next((HUB_DIR / "app/static/vendor").glob("three-*/three.module.min.js"))
        r = client.get(f"/static/vendor/{vendor.parent.name}/{vendor.name}")
        self.assertEqual(r.status_code, 200)
        self.assertIn("immutable", r.headers["cache-control"])  # versioned folder: downloaded once, not every visit
        self.assertIn("no-store", client.get("/static/vendor/missing.js").headers["cache-control"])

    def test_e2e_first_load_payloads(self) -> None:
        client = TestClient(hub_main.app)
        with client.websocket_connect("/ws") as ws:
            msg = ws.receive_json()
        self.assertEqual(msg["type"], "snapshot")
        data = msg["data"]
        for key in (
            "calendar", "weather", "winix",
            "dyson", "shark", "lennox", "devices", "stocks", "commute", "plug", "pond",
            "todos", "routine", "pickup",
        ):
            self.assertIn(key, data, f"Missing key in WS snapshot data: {key}")

        client = TestClient(hub_main.app)
        resp = client.get("/api/integrations/health")
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertIn(data["overall_status"], ("ok", "warn", "error"))
        self.assertEqual(data["summary"]["total"], 9)
        names = {s["service"] for s in data["services"]}
        self.assertEqual(names, {"weather", "calendar", "stocks", "commute", "winix", "dyson", "shark", "lennox", "wyze"})
        # Ensure JSON is strictly serializable and contains no raw key fields
        blob = json.dumps(data)
        self.assertNotIn("wyze_password", blob)
        self.assertNotIn("tomtom_api_key", blob)

        client = TestClient(hub_main.app)
        resp = client.get("/api/commute")
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        for key in ("configured", "active_window", "routes"):
            self.assertIn(key, data)
        self.assertIsInstance(data["routes"], list)

    def test_e2e_pond_simulate_history_fault_separation_and_cleanup(self) -> None:
        client = TestClient(hub_main.app)
        with tempfile.TemporaryDirectory() as td:
            temp_db = HubDatabase(str(Path(td) / "e2e.db"))
            with patch.object(hub_main, "db", temp_db), \
                 patch.object(hub_main.mqtt_worker, "connected", False):
                # 1) Seed 24h sim history
                sim = client.post("/api/pond/simulate", json={"mode": "seed24h"})
                self.assertEqual(sim.status_code, 200)
                self.assertEqual(sim.json()["effective_status"], "online")

                # 2) Query history with & without sim rows
                h_with = client.get("/api/pond/history?hours=24&include_sim=true")
                self.assertEqual(h_with.status_code, 200)
                self.assertGreater(h_with.json()["count"], 10)

                h_real = client.get("/api/pond/history?hours=24&include_sim=false")
                self.assertEqual(h_real.status_code, 200)
                self.assertEqual(h_real.json()["count"], 0)

                # 3) Fault separation: hardware fault must NOT raise false water alert
                fault = client.post("/api/pond/simulate", json={"mode": "fault"})
                self.assertEqual(fault.status_code, 200)
                state = client.get("/api/pond/state").json()
                self.assertIn("ph_probe_open", state["telemetry"]["sensor_fault_flags"])
                self.assertEqual(state["telemetry"]["alert_state"], "OK")

                # 4) Clean up all sim rows
                clr = client.delete("/api/pond/sim")
                self.assertEqual(clr.status_code, 200)
                self.assertGreater(clr.json()["cleared"]["deleted_telemetry"], 0)
                self.assertEqual(client.get("/api/pond/history?hours=24&include_sim=true").json()["count"], 0)

    def test_e2e_wyze_plug_cycle_flow(self) -> None:
        client = TestClient(hub_main.app)
        with patch.object(hub_main.wyze_service, "is_configured", return_value=True), \
             patch.object(
                 hub_main.wyze_service,
                 "_set_power_sync",
                 side_effect=lambda on: {"plug_name": "iPad Plug", "is_on": on, "is_online": True},
             ):
            r_on = client.post("/api/plug/on?battery_pct=40&source=e2e")
            self.assertEqual(r_on.status_code, 200)
            self.assertTrue(r_on.json()["is_on"])
            self.assertEqual(r_on.json()["battery_pct"], 40)
            self.assertEqual(r_on.json()["result"], "ok")
            self.assertIsNone(r_on.json()["error"])

            st = client.get("/api/plug/status")
            self.assertEqual(st.status_code, 200)
            self.assertTrue(st.json()["is_on"])

            r_off = client.post("/api/plug/off?battery_pct=70&source=e2e")
            self.assertEqual(r_off.status_code, 200)
            self.assertFalse(r_off.json()["is_on"])
            self.assertEqual(r_off.json()["battery_pct"], 70)
            self.assertEqual(r_off.json()["result"], "ok")
            self.assertIsNone(r_off.json()["error"])


if __name__ == "__main__":
    unittest.main()
