"""Reliability & failover tests for cache corruption, upstream outages, stale transitions, and pruning."""
from __future__ import annotations

import asyncio
import sys
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch

HUB_DIR = Path(__file__).resolve().parents[1] / "hub"
if str(HUB_DIR) not in sys.path:
    sys.path.insert(0, str(HUB_DIR))

from app.api_health import _age_seconds
from app.commute_service import CommuteService
from app.config import Settings
from app.devices_service import DevicesService, is_private_mac, load_house, norm_mac
from app.dyson_service import DysonService
from app.lan_device import LanDevice
from app.weather_service import WeatherService
from app.winix_service import WinixService


class TestReliabilityAndFailover(unittest.TestCase):
    def test_corrupt_disk_caches_recover_gracefully(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            for name in ("commute_cache.json", "weather_cache.json", "stocks_cache.json"):
                (Path(td) / name).write_text("{truncated-corrupt-json", encoding="utf-8")
            cfg = Settings(cache_dir=td)
            self.assertIsNone(CommuteService(cfg)._latest)
            self.assertIsNone(WeatherService(cfg)._latest)

    def test_unconfigured_purifiers_do_not_raise(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            svc = WinixService(Settings(cache_dir=td, winix_username="", winix_password=""))
            out = asyncio.run(svc.refresh())
            self.assertFalse(out["configured"])
            self.assertEqual(out["devices"], [])

        with tempfile.TemporaryDirectory() as td:
            svc = DysonService(Settings(cache_dir=td, dyson_host="", dyson_serial="", dyson_credential=""))
            out = asyncio.run(svc.refresh())
            self.assertFalse(out["configured"])
            self.assertEqual(out["devices"], [])

    def test_dyson_is_found_again_when_its_address_changes(self) -> None:
        mac, old, new, shark = "44:6f:f8:00:00:01", "192.168.1.57", "192.168.1.80", "192.168.1.77"
        arp = {old: mac, shark: "5c:c5:63:00:00:01"}
        listening = {old, shark}
        polled = []

        def poll(self, host, timeout_s=6.0):
            polled.append(host)
            return {"brand": "dyson"}

        with tempfile.TemporaryDirectory() as td, \
                patch("app.lan_device._read_arp", lambda: dict(arp)), \
                patch("app.lan_device._port_open", lambda h, timeout_s=2.0: h in listening), \
                patch.object(DysonService, "_poll_sync", poll):
            cfg = Settings(cache_dir=td, dyson_host=old, dyson_serial="S1", dyson_credential="x")
            svc = DysonService(cfg)
            self.assertIsNone(asyncio.run(svc.refresh())["error"])

            # It moves, and another device takes its old address: only the new address may get the login
            arp.update({old: arp[shark], new: mac})
            listening.add(new)
            polled.clear()
            self.assertIsNone(asyncio.run(svc.refresh())["error"])
            self.assertEqual(polled, [new])
            self.assertEqual(DysonService(cfg)._lan.host, new, "new address survives a restart")
            moved_env = Settings(cache_dir=td, dyson_host="192.168.1.9", dyson_serial="S1", dyson_credential="x")
            self.assertEqual(DysonService(moved_env)._lan.host, "192.168.1.9", "an edited .env wins")

            # Unplugged: one search, then no more until SEARCH_EVERY_S has passed
            listening.discard(new)
            polled.clear()
            with patch("app.lan_device._find_by_mac", return_value=None) as find:
                for _ in range(3):
                    self.assertIn("Dyson", asyncio.run(svc.refresh())["error"])
                self.assertEqual(find.call_count, 1)
            self.assertEqual(polled, [])

            # Back at the same address: works at once, without waiting for the next search
            listening.add(new)
            self.assertIsNone(asyncio.run(svc.refresh())["error"])

    def test_new_address_is_kept_when_its_first_read_fails(self) -> None:
        mac, old, new = "44:6f:f8:00:00:01", "192.168.1.57", "192.168.1.80"
        arp, listening = {old: mac}, {old}
        with tempfile.TemporaryDirectory() as td, \
                patch("app.lan_device._read_arp", lambda: dict(arp)), \
                patch("app.lan_device._port_open", lambda h, timeout_s=2.0: h in listening):
            lan = LanDevice("Dyson", Path(td) / "loc.json", old)
            lan.poll(lambda host: {})
            arp.clear()
            arp[new] = mac
            listening.clear()
            listening.add(new)

            def slow(host: str) -> dict:
                raise TimeoutError(host)

            with self.assertRaises(TimeoutError):
                lan.poll(slow)
            self.assertEqual(lan.poll(lambda host: {"host": host}), {"host": new}, "no 15 minute wait")

    def test_winix_names_from_env_replace_the_app_names(self) -> None:
        found = [{"device_id": "1", "alias": "Bed Room"}, {"device_id": "2", "alias": "Dining Room"}]
        with tempfile.TemporaryDirectory() as td, \
                patch("app.winix_service._discover_winix_devices_sync", return_value=found):
            svc = WinixService(Settings(cache_dir=td, winix_names="bed room = Guest b/r; junk; Hall="))
            stubs = asyncio.run(svc._get_device_stubs(False))
        self.assertEqual([s["alias"] for s in stubs], ["Guest b/r", "Dining Room"])

    def test_old_winix_power_is_not_shown_as_current(self) -> None:
        from app import main

        with tempfile.TemporaryDirectory() as td:
            svc = WinixService(Settings(_env_file=None, cache_dir=td, winix_username="a", winix_password="b"))
            svc._latest = {"configured": True, "synced_at_utc": "2026-07-01T00:00:00Z", "error": None,
                           "devices": [{"mac": "847207000001", "alias": "Hall", "power": "on"}]}
            with patch.object(main, "winix_service", svc):
                self.assertIs(main._own_devices()["847207000001"]["is_on"], True)
                with patch("app.winix_service._discover_winix_devices_sync", side_effect=RuntimeError("refused")):
                    asyncio.run(svc.refresh())
                shown = main._own_devices()["847207000001"]
        self.assertEqual((shown["name"], shown["is_on"]), ("Hall", None))

    def test_mistyped_house_entries_are_skipped_and_logged_once(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            house = Path(td) / "house.yaml"
            house.write_text("rooms:\n  - {id: hall, rect: [0, 0, 5, 9], furniture: [stool, {item: desk, at: [1, 1]}]}\n  - attic\n"
                             "  - {id: den, rect: [5, 0, 5, 9], furniture: bench}\n"
                             "devices:\n  - oops\n  - {mac: '84:e3:42:00:00:01', name: Heater, room: hall}\n"
                             "  - {mac: '84:e3:42:00:00:02', name: Fan, room: [hall]}\n", encoding="utf-8")
            with self.assertLogs("hub.devices", "WARNING") as logs:
                found = load_house(str(house))
            with self.assertNoLogs("hub.devices", "WARNING"):
                load_house(str(house))
        self.assertEqual([(r["id"], [f["item"] for f in r["furniture"]]) for r in found["rooms"]], [("hall", ["desk"]), ("den", [])])
        self.assertEqual([(d["name"], d["room"]) for d in found["devices"].values()], [("Heater", "hall"), ("Fan", None)])
        self.assertEqual(len(logs.output), 4)
        self.assertIn("'stool' in furniture of room hall", "".join(logs.output))

    def test_device_list_names_groups_and_offline(self) -> None:
        plug, phone, tuya, lamp = "2c:aa:8e:00:00:01", "f6:98:2f:00:00:01", "84:e3:42:00:00:01", "2c:aa:8e:00:00:02"
        self.assertEqual(norm_mac("2CAA8E000001"), plug)
        self.assertEqual(norm_mac("bad"), "")
        self.assertTrue(is_private_mac(phone) and not is_private_mac(plug))

        known = {plug: {"name": "Office Lamp", "group": "plugs", "is_on": True}, lamp: {"name": "Old lamp", "group": "plugs"}}
        here = {plug: "192.168.1.2", phone: "192.168.1.3", tuya: "192.168.1.4"}
        with tempfile.TemporaryDirectory() as td:
            house = Path(td) / "house.yaml"
            house.write_text("rooms:\n  - {id: hall, rect: [0, 0, 5, 9], furniture: [{item: desk, at: [1, 1]}, {item: rug}]}\n  - {id: bad, rect: [0]}\ndoors:\n  - [0, 1, 0, 3]\n  - oops\nwindows:\n  - [0, 5, 0, 7]\n  - [1]\nglass_doors:\n  - [5, 2, 5, 8]\npet: Rex\n"
                             f"devices:\n  - {{mac: '{tuya}', name: Heater, group: other, room: hall, at: [1, 2], turn: 90}}\n"
                             f"  - {{mac: '{plug}', room: attic}}\n  - {{mac: nonsense}}\n", encoding="utf-8")
            svc = DevicesService(Settings(cache_dir=td, lan_router="192.168.1.1", house_file=str(house)), None, None)
            svc._latest["devices"] = svc._merge(here, known, 1000.0)
            shown = svc.get_cached()
            self.assertEqual(([r["id"] for r in shown["house"]["rooms"]], shown["house"]["doors"]), (["hall"], [[0, 1, 0, 3]]))
            self.assertEqual((shown["house"]["windows"], shown["house"]["pet"]), ([[0, 5, 0, 7]], "Rex"))
            self.assertEqual(shown["house"]["glass_doors"], [[5, 2, 5, 8]])
            self.assertEqual(shown["house"]["rooms"][0]["furniture"], [{"item": "desk", "at": [1, 1], "turn": 0}])
            by_mac = {d["mac"]: d for d in shown["devices"]}
            self.assertEqual((by_mac[tuya]["room"], by_mac[tuya]["at"], by_mac[tuya]["turn"], by_mac[plug]["room"]), ("hall", [1, 2], 90, None))
            self.assertEqual((by_mac[plug]["name"], by_mac[plug]["is_on"], by_mac[plug]["online"]), ("Office Lamp", True, True))
            self.assertEqual((by_mac[phone]["group"], by_mac[phone]["named"]), ("phones", False))
            self.assertEqual((by_mac[tuya]["name"], by_mac[tuya]["group"]), ("Heater", "other"))
            self.assertEqual((by_mac[lamp]["online"], by_mac[lamp]["last_seen_utc"]), (False, None), "on the account, not on the Wi-Fi")

            cloud = svc._merge(here, {lamp: {"name": "Thermostat", "group": "air", "online": True, "detail": "68°F"}}, 1000.0)
            self.assertIn((lamp, True, "68°F"), [(d["mac"], d["online"], d["detail"]) for d in cloud])

            # One missed check changes nothing; after two, the plug is offline and the unnamed phone is dropped
            self.assertTrue(all(d["online"] for d in svc._merge({}, {}, 1300.0)))
            later = {d["mac"]: d for d in svc._merge({}, {}, 1600.0)}
            self.assertEqual((later[plug]["online"], later[plug]["is_on"], later[plug]["name"]), (False, None, "Office Lamp"))
            self.assertNotIn(phone, later)
            self.assertEqual(svc._merge({}, {}, 1000.0 + 15 * 86400), [], "forgotten after two weeks")
            house.write_text(f"devices:\n  - {{mac: '{tuya}', hidden: true}}\n", encoding="utf-8")
            self.assertEqual({d["mac"] for d in svc.get_cached()["devices"]}, set(by_mac) - {tuya})
            house.write_text("rooms: [", encoding="utf-8")
            self.assertEqual(load_house(str(house)), {"rooms": [], "doors": [], "windows": [], "glass_doors": [], "devices": {}}, "a typo must not break the list")

    def test_age_seconds_clamps_future_and_handles_invalid(self) -> None:
        now = datetime(2026, 12, 26, 20, 0, tzinfo=timezone.utc)
        self.assertIsNone(_age_seconds(None, now))
        self.assertIsNone(_age_seconds("not-a-timestamp", now))
        self.assertEqual(_age_seconds("2026-12-26T22:00:00Z", now), 0)
        self.assertEqual(_age_seconds("2026-12-26T19:55:00Z", now), 300)

    def test_dyson_poll_error_persists_in_cached_state(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            cfg = Settings(cache_dir=td, dyson_host="192.168.1.5", dyson_serial="SER123", dyson_credential="pass")
            svc = DysonService(cfg)
            with patch.object(svc._lan, "poll", side_effect=TimeoutError("no reply")):
                res = asyncio.run(svc.refresh())
            self.assertIn("no reply", res["error"])
            self.assertIn("no reply", svc.get_cached()["error"])

    def test_ws_broadcast_isolates_slow_socket_and_disconnects_it(self) -> None:
        from app.main import ConnectionManager

        class FakeWS:
            def __init__(self, hang: bool = False) -> None:
                self.hang = hang
                self.sent = []

            async def accept(self) -> None:
                pass

            async def send_json(self, msg: dict) -> None:
                if self.hang:
                    await asyncio.sleep(60)
                self.sent.append(msg)

        async def run() -> None:
            mgr = ConnectionManager()
            good, bad = FakeWS(), FakeWS(hang=True)
            await mgr.connect(good)
            await mgr.connect(bad)
            orig_wait_for = asyncio.wait_for

            async def short_wait(coro, timeout=None):
                return await orig_wait_for(coro, 0.05)

            with patch("app.main.asyncio.wait_for", side_effect=short_wait):
                await mgr.broadcast({"type": "ping"})
            self.assertEqual(good.sent, [{"type": "ping"}])
            self.assertIn(good, mgr._connections)
            self.assertNotIn(bad, mgr._connections)

        asyncio.run(run())

    def test_lennox_retrieve_401_breaks_immediately(self) -> None:
        import httpx
        from app.lennox_service import LennoxCloud

        calls = {"retrieve": 0}

        def handler(req: httpx.Request) -> httpx.Response:
            if "requestData" in str(req.url):
                return httpx.Response(200, json={})
            if "retrieve" in str(req.url):
                calls["retrieve"] += 1
                return httpx.Response(401, json={})
            return httpx.Response(200, json={})

        cloud = LennoxCloud("a@b.c", "pw", "mapp01", transport=httpx.MockTransport(handler), wait_s=0.0)
        cloud._headers = {"authorization": "expired"}
        cloud._system = "sys1"
        with self.assertRaises(TimeoutError):
            asyncio.run(cloud.read())
        self.assertEqual(calls["retrieve"], 1)
        self.assertEqual(cloud._headers, {})

    def test_winix_locale_patch_is_idempotent_and_token_file_is_0600(self) -> None:
        import locale
        import stat
        from app import winix_service

        winix_service._ensure_safe_setlocale()
        fn1 = locale.setlocale
        winix_service._ensure_safe_setlocale()
        self.assertIs(locale.setlocale, fn1)

        with tempfile.TemporaryDirectory() as td:
            p = Path(td) / "winix_auth.json"
            winix_service._write_private_json(p, {"access_token": "tok"})
            self.assertEqual(stat.S_IMODE(p.stat().st_mode), 0o600)


if __name__ == "__main__":
    unittest.main()
