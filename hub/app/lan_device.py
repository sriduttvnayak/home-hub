"""Keeps track of a device on the home Wi-Fi (Dyson, Shark) so it needs no static IP address."""
from __future__ import annotations

import ipaddress
import json
import logging
import socket
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any, Callable, Dict, Optional, Tuple

logger = logging.getLogger("hub.lan")

MQTT_PORT = 1883
ARP_FILES = (Path("/host/proc_net/arp"), Path("/proc/net/arp"))  # the Pi's own table first, then the container's
SEARCH_EVERY_S = 900  # while a device is unplugged, search the network at most this often


def _read_arp() -> Dict[str, str]:
    """IP -> MAC for devices this machine has talked to recently."""
    for path in ARP_FILES:
        try:
            rows = [line.split() for line in path.read_text(encoding="utf-8").splitlines()[1:]]
        except OSError:
            continue
        return {r[0]: r[3].lower() for r in rows if len(r) >= 4 and r[2] != "0x0" and r[3] != "00:00:00:00:00:00"}
    return {}


def _port_open(host: str, timeout_s: float = 2.0) -> bool:
    try:
        with socket.create_connection((host, MQTT_PORT), timeout=timeout_s):
            return True
    except OSError:
        return False


def _find_by_mac(mac: str, near_host: str) -> Optional[str]:
    """Look through the /24 around the last known address for the device with this MAC."""
    try:
        hosts = [str(ip) for ip in ipaddress.IPv4Network(f"{near_host}/24", strict=False).hosts()]
    except ValueError:
        return None
    with ThreadPoolExecutor(max_workers=64) as pool:
        listening = [h for h, is_open in zip(hosts, pool.map(_port_open, hosts)) if is_open]
    arp = _read_arp()
    return next((h for h in listening if arp.get(h) == mac), None)


class LanDevice:
    """Remembers the last address and MAC that worked, and finds the new address by MAC when the router changes it."""

    def __init__(self, label: str, location_file: Path, configured_host: str, serial: str = "") -> None:
        self.label = label
        self.location_file = location_file
        self.configured_host = configured_host.strip()
        self.serial = serial.strip()
        self.host, self.mac = self._load()
        self._last_search: Optional[float] = None

    def _load(self) -> Tuple[str, str]:
        """The saved address, unless .env has since been pointed at another address or device."""
        try:
            loc = json.loads(self.location_file.read_text(encoding="utf-8"))
            if loc["serial"] == self.serial and loc["configured_host"] == self.configured_host:
                return loc["host"], loc["mac"]
            if self.serial and loc["serial"] == self.serial:
                return self.configured_host, loc["mac"]
        except (OSError, ValueError, KeyError, TypeError):
            pass
        return self.configured_host, ""

    def _remember(self, host: str) -> None:
        mac = _read_arp().get(host) or self.mac
        if not mac or (host, mac) == (self.host, self.mac):
            return
        self.host, self.mac = host, mac
        try:
            self.location_file.write_text(json.dumps({
                "configured_host": self.configured_host, "serial": self.serial, "host": host, "mac": mac,
            }), encoding="utf-8")
        except OSError:
            pass

    def poll(self, read: Callable[[str], Dict[str, Any]]) -> Dict[str, Any]:
        """Call `read(host)` at the last known address, or at the new one if the device has moved."""
        host = self.host
        # The router may have given the old address to another device: never talk to that one (or send it a password).
        if not self.mac or (_port_open(host) and _read_arp().get(host) in (None, self.mac)):
            result = read(host)
        else:
            now = time.monotonic()
            if self._last_search is not None and now - self._last_search < SEARCH_EVERY_S:
                raise ConnectionError(f"{self.label} not reachable at {host}")
            self._last_search = now
            found = _find_by_mac(self.mac, host)
            if not found:
                raise ConnectionError(f"{self.label} not found on the network (last seen at {host})")
            logger.info("%s is now at %s (was %s)", self.label, found, host)
            host = found
            self._remember(host)  # before reading: if that fails, the next poll must not go back to the old address
            result = read(host)
        self._last_search = None
        self._remember(host)
        return result
