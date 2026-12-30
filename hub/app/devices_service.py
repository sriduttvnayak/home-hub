"""Lists the devices on the home Wi-Fi by MAC, with the status each one offers without a new login. Read only."""
from __future__ import annotations

import asyncio
import json
import logging
import socket
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Awaitable, Callable, Dict, List, Optional, Tuple

import httpx

from .config import Settings
from .lan_device import _read_arp
from .safe_errors import safe_error
from .yaml_cache import load_yaml_cached

logger = logging.getLogger("hub.devices")

GROUPS = ("network", "plugs", "cameras", "speakers", "air", "phones", "other")
MISSES_BEFORE_OFFLINE = 2  # a sleeping phone or plug often misses one check
FORGET_AFTER_S = 14 * 86400

# First half of the MAC -> (maker, group). Only makers seen in homes like this one; anything else is "Unknown device"
MAKERS: Dict[str, Tuple[str, str]] = {
    **dict.fromkeys(("b0:e4:d5", "f0:ef:86", "30:fd:38", "cc:f4:11", "e4:5e:1b"), ("Google", "speakers")),
    **dict.fromkeys(("84:e3:42", "7c:f6:66", "70:89:76"), ("Tuya smart device", "plugs")),
    **dict.fromkeys(("9c:24:10", "80:6a:34"), ("Smart device (Bouffalo chip)", "plugs")),
    **dict.fromkeys(("58:b9:65", "b0:ec:69", "68:ef:dc"), ("Apple device", "phones")),
    **dict.fromkeys(("64:cd:c2", "40:89:c6"), ("Amazon device", "other")),
    "2c:aa:8e": ("Wyze device", "plugs"),
    "3c:a0:70": ("Blink device", "cameras"),
    "04:c2:9b": ("Aura photo frame", "speakers"),
    "84:72:07": ("Winix purifier", "air"),
    "44:6f:f8": ("Dyson", "air"),
}


def norm_mac(mac: Any) -> str:
    digits = "".join(c for c in str(mac or "").lower() if c in "0123456789abcdef")
    return ":".join(digits[i:i + 2] for i in range(0, 12, 2)) if len(digits) == 12 else ""


def is_private_mac(mac: str) -> bool:
    """Phones and laptops make up a MAC per network; it says nothing about the maker."""
    return bool(int(mac[1], 16) & 2)


def _numbers(value: Any, count: int) -> bool:
    return isinstance(value, list) and len(value) == count and all(isinstance(v, (int, float)) for v in value)


def _turn(entry: Dict[str, Any]) -> float:
    return entry["turn"] if isinstance(entry.get("turn"), (int, float)) else 0


_reported: set = set()  # house.yaml is read often, so each mistake is logged once


def _entries(value: Any, where: str) -> List[Dict[str, Any]]:
    """The mappings in a house.yaml list; anything else in it is skipped and logged."""
    items = value if isinstance(value, list) else [] if value is None else [value]
    for item in items:
        problem = f"{str(item)[:40]!r} in {where}"
        if not isinstance(item, dict) and problem not in _reported:
            _reported.add(problem)
            logger.warning("house.yaml: skipped %s, expected {key: value} entries", problem)
    return [item for item in items if isinstance(item, dict)]


def load_house(path: str) -> Dict[str, Any]:
    """Read config/house.yaml: rooms, doors and, per MAC, the owner's name, group and room. Skips entries that make no sense."""
    empty: Dict[str, Any] = {"rooms": [], "doors": [], "windows": [], "glass_doors": [], "devices": {}}
    try:
        raw = load_yaml_cached(path) or {}
        rooms = [
            {"id": str(r["id"]), "name": str(r.get("name") or ""), "kind": str(r.get("kind") or ""),
             "open": bool(r.get("open")), "rect": r["rect"],
             "furniture": [
                 {"item": str(f.get("item")), "at": f["at"], "turn": _turn(f)}
                 for f in _entries(r.get("furniture"), f"furniture of room {r['id']}") if _numbers(f.get("at"), 2)
             ]}
            for r in _entries(raw.get("rooms"), "rooms") if r.get("id") and _numbers(r.get("rect"), 4)
        ]
        ids = [r["id"] for r in rooms]  # a list, so that a mistyped room of any kind can be looked up
        devices = {}
        for d in _entries(raw.get("devices"), "devices"):
            mac = norm_mac(d.get("mac"))
            if mac:
                devices[mac] = {
                    "name": str(d.get("name") or "").strip(),
                    "group": d.get("group") if d.get("group") in GROUPS else None,
                    "room": d.get("room") if d.get("room") in ids else None,
                    "at": d.get("at") if _numbers(d.get("at"), 2) else None,
                    "turn": _turn(d),
                    "hidden": d.get("hidden") is True,
                }
        gaps = {key: [g for g in raw.get(key) or [] if _numbers(g, 4)] for key in ("doors", "windows", "glass_doors")}
        raw_pond = raw.get("pond") if isinstance(raw.get("pond"), dict) else None
        pond = (
            {
                "at": raw_pond["at"],
                "length": float(raw_pond.get("length", 13.0)),
                "width": float(raw_pond.get("width", 5.6)),
                "turn": _turn(raw_pond),
            }
            if raw_pond and _numbers(raw_pond.get("at"), 2)
            else None
        )
        return {"rooms": rooms, **gaps, "devices": devices, "pet": str(raw.get("pet") or "").strip()[:20], "pond": pond}
    except FileNotFoundError:
        return empty
    except Exception as exc:
        logger.warning("Ignoring house.yaml (%s)", type(exc).__name__)
        return empty


def _uptime(seconds: Any) -> str:
    if not isinstance(seconds, (int, float)):
        return ""
    days, hours = int(seconds // 86400), int(seconds % 86400 // 3600)
    return f"Up {days}d {hours}h" if days else f"Up {hours}h"


def _nudge(router: str) -> None:
    """Send one empty packet to every address, so the Pi's ARP table learns who is there."""
    prefix = router.rsplit(".", 1)[0]
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
        for i in range(1, 255):
            try:
                sock.sendto(b"", (f"{prefix}.{i}", 9))
            except OSError:
                pass
            time.sleep(0.01)


Known = Dict[str, Dict[str, Any]]  # MAC -> any of name, group, detail, online, is_on


class DevicesService:
    def __init__(
        self,
        settings: Settings,
        list_wyze: Callable[[], Awaitable[List[Dict[str, Any]]]],
        list_own: Callable[[], Known],
    ) -> None:
        self.settings = settings
        self._list_wyze = list_wyze
        self._list_own = list_own  # devices other hub services already read (Winix, Dyson, Shark)
        self.seen_file = Path(settings.cache_dir) / "devices_seen.json"
        self._seen: Dict[str, Dict[str, Any]] = self._load_seen()
        self._latest: Dict[str, Any] = {"synced_at_utc": None, "error": None, "internet": None, "devices": []}

    def is_configured(self) -> bool:
        return bool(self.settings.lan_router.strip())

    def get_cached(self) -> Dict[str, Any]:
        """The last check, with the names and rooms house.yaml has right now."""
        house = load_house(self.settings.house_file)
        devices = []
        for d in self._latest["devices"]:
            own = house["devices"].get(d["mac"], {})
            if own.get("hidden"):
                continue
            devices.append({
                **d,
                "name": own.get("name") or d["name"],
                "named": d["named"] or bool(own.get("name")),
                "group": own.get("group") or d["group"],
                "room": own.get("room"),
                "at": own.get("at"),
                "turn": own.get("turn", 0),
            })
        devices.sort(key=lambda d: (GROUPS.index(d["group"]), not d["online"], not d["named"], d["name"].lower(), d["mac"]))
        return {
            "configured": self.is_configured(),
            **self._latest,
            "devices": devices,
            "house": {k: house.get(k) for k in ("rooms", "doors", "windows", "glass_doors", "pet", "pond")} if house["rooms"] else None,
        }

    def _load_seen(self) -> Dict[str, Dict[str, Any]]:
        try:
            saved = json.loads(self.seen_file.read_text(encoding="utf-8"))
            return {m: v for m, v in saved.items() if norm_mac(m) == m and isinstance(v["last_seen"], (int, float))}
        except (OSError, ValueError, KeyError, TypeError, AttributeError):
            return {}

    def _scan_sync(self) -> Dict[str, str]:
        """MAC -> IP of everything answering now."""
        router = self.settings.lan_router.strip()
        _nudge(router)
        time.sleep(9)  # the Pi needs about 8 s to give up on an address that no longer answers
        prefix = router.rsplit(".", 1)[0] + "."
        return {norm_mac(mac): ip for ip, mac in _read_arp().items() if ip.startswith(prefix) and norm_mac(mac)}

    async def _read_google(self, client: httpx.AsyncClient, ip: str) -> Dict[str, Any]:
        """Name of a Google speaker, and status of a Nest Wifi router or point. Both answer without a login."""
        async def get(url: str) -> Dict[str, Any]:
            try:
                resp = await client.get(url)
                body = resp.json() if resp.status_code == 200 else {}
                return body if isinstance(body, dict) else {}
            except (httpx.HTTPError, ValueError):
                return {}

        cast, wifi = await asyncio.gather(
            get(f"http://{ip}:8008/setup/eureka_info"), get(f"http://{ip}/api/v1/status")
        )
        out: Dict[str, Any] = {"name": cast.get("name")}
        system = wifi.get("system") or {}
        if system:
            is_router = system.get("groupRole") == "root"
            out.update(group="network", detail=_uptime(system.get("uptime")))
            out["name"] = out["name"] or ("Main router" if is_router else "Wi-Fi extender")
            if is_router:
                out["internet"] = {"online": (wifi.get("wan") or {}).get("online"), "uptime_s": system.get("uptime")}
        return out

    async def refresh(self) -> Dict[str, Any]:
        if not self.is_configured():
            return self.get_cached()
        try:
            here = await asyncio.to_thread(self._scan_sync)
            if not here:
                raise RuntimeError("No devices answered")
        except Exception as exc:
            logger.warning("Device scan failed: %s", safe_error(exc))
            self._latest = {**self._latest, "error": f"Device scan failed: {safe_error(exc)}"}
            return self.get_cached()

        google = [mac for mac in here if MAKERS.get(mac[:8], ("",))[0] == "Google"]
        async with httpx.AsyncClient(timeout=4.0) as client:
            answers = await asyncio.gather(*(self._read_google(client, here[mac]) for mac in google))
        known: Known = dict(zip(google, answers))
        for item in await self._list_wyze():
            mac = norm_mac(item.get("mac"))
            if mac:
                known[mac] = item
        for mac, item in self._list_own().items():
            if norm_mac(mac):
                known[norm_mac(mac)] = item

        internet = next((k["internet"] for k in known.values() if k.get("internet")), None)
        self._latest = {
            "synced_at_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "error": None,
            "internet": internet,
            "devices": self._merge(here, known, time.time()),
        }
        try:
            self.seen_file.write_text(json.dumps(self._seen), encoding="utf-8")
        except OSError:
            pass
        return self.get_cached()

    def _merge(self, here: Dict[str, str], known: Known, now: float) -> List[Dict[str, Any]]:
        for mac, ip in here.items():
            self._seen[mac] = {**self._seen.get(mac, {}), "ip": ip, "last_seen": now, "misses": 0}
        for mac, item in self._seen.items():
            if mac not in here:
                item["misses"] = item.get("misses", 0) + 1

        mine = load_house(self.settings.house_file)["devices"]
        devices = []
        for mac in {*self._seen, *known}:
            seen, info = self._seen.get(mac, {}), known.get(mac, {})
            maker, group = MAKERS.get(mac[:8], ("Phone or laptop", "phones") if is_private_mac(mac) else ("Unknown device", "other"))
            # Remember what a device called itself, so it keeps its name while it is off
            name = info.get("name") or seen.get("name")
            group = info.get("group") or seen.get("group") or group
            if mac in self._seen and info.get("name"):
                seen.update(name=info["name"], group=group, kind=info.get("kind"))
            # A device read through its maker's cloud may not be visible on the Wi-Fi, so it can say itself that it is online
            online = bool(info.get("online")) or (bool(seen) and seen["misses"] < MISSES_BEFORE_OFFLINE)
            if not online and mac not in known:
                gone_s = now - seen["last_seen"]
                if gone_s > FORGET_AFTER_S or (is_private_mac(mac) and not name and mac not in mine):
                    del self._seen[mac]  # a visitor's phone, or something long gone
                    continue
            devices.append({
                "mac": mac,
                "ip": seen.get("ip"),
                "name": name or maker,
                "named": bool(name),
                "group": group,
                "kind": info.get("kind") or seen.get("kind"),
                "online": online,
                "is_on": info.get("is_on") if online else None,
                "detail": (info.get("detail") or "") if online else "",
                "last_seen_utc": datetime.fromtimestamp(seen["last_seen"], timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ") if seen else None,
            })
        return devices
