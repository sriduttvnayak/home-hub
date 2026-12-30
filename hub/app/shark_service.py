"""Reads a Shark robot vacuum's battery and status over the home Wi-Fi. Read only: it never sends a cleaning command."""
from __future__ import annotations

import asyncio
import base64
import json
import logging
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import paho.mqtt.client as mqtt

from .config import Settings
from .lan_device import MQTT_PORT, LanDevice
from .safe_errors import safe_error

logger = logging.getLogger("hub.shark")

# Protocol as worked out by https://github.com/sharkiqlibs/sharklocal: base64 protobuf, no login
COMMAND_TOPIC = "/qfeel/PbInput"
STATUS_TOPIC = "/qfeel/PbOutput"
STATUS_REQUEST = "QgIIAw=="
MODES = {6: "cleaning", 7: "returning", 13: "docked", 14: "docked"}  # sharklocal calls 13 "docking", but ours stays on 13 on its dock
CHARGING_ON_DOCK = 3


def _varint(buf: bytes, pos: int) -> Tuple[int, int]:
    value = shift = 0
    while True:
        byte = buf[pos]
        pos += 1
        value |= (byte & 0x7F) << shift
        shift += 7
        if byte < 0x80:
            return value, pos


def _fields(buf: bytes) -> Dict[int, Any]:
    """Top-level protobuf fields: numbers as int, nested messages and strings as bytes."""
    out: Dict[int, Any] = {}
    pos = 0
    while pos < len(buf):
        key, pos = _varint(buf, pos)
        kind = key & 7
        if kind == 0:
            out[key >> 3], pos = _varint(buf, pos)
        elif kind == 2:
            size, pos = _varint(buf, pos)
            if pos + size > len(buf):
                raise ValueError("truncated message")
            out[key >> 3] = buf[pos:pos + size]
            pos += size
        elif kind in (1, 5):
            pos += 8 if kind == 1 else 4
        else:
            raise ValueError("not a protobuf message")
    return out


def parse_shark_status(payload: bytes) -> Optional[Dict[str, Any]]:
    """Battery and status from one message, or None for the vacuum's other messages (such as maps)."""
    try:
        msg = _fields(base64.b64decode(payload))
        battery = _fields(msg[9])
        battery_pct = battery[8]
    except (ValueError, IndexError, KeyError, TypeError):
        return None
    if not isinstance(battery_pct, int) or not 0 <= battery_pct <= 100:
        return None
    charging = battery.get(1) == CHARGING_ON_DOCK
    return {
        "battery_pct": battery_pct,
        "charging": charging,
        "status": "docked" if charging else MODES.get(msg.get(4), "unknown"),
    }


class SharkService:
    """Polls a Shark robot vacuum directly over LAN MQTT (port 1883, no login, no cloud)."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        cache_dir = Path(settings.cache_dir)
        cache_dir.mkdir(parents=True, exist_ok=True)
        self._lan = LanDevice("Shark", cache_dir / "shark_location.json", settings.shark_host)
        self._latest: Dict[str, Any] = {"synced_at_utc": None, "error": None, "vacuum": None}

    @property
    def mac(self) -> str:
        return self._lan.mac

    def is_configured(self) -> bool:
        return bool(self.settings.shark_host.strip())

    def get_cached(self) -> Dict[str, Any]:
        return {"configured": self.is_configured(), **self._latest}

    def _poll_sync(self, host: str, timeout_s: float = 6.0) -> Dict[str, Any]:
        found: List[Dict[str, Any]] = []
        refused: List[str] = []
        done = threading.Event()

        def on_connect(client: mqtt.Client, userdata: Any, flags: Any, rc: Any, props: Any = None) -> None:
            if rc != 0:
                refused.append(str(rc))
                done.set()
                return
            client.subscribe(STATUS_TOPIC)
            client.publish(COMMAND_TOPIC, STATUS_REQUEST)

        def on_message(client: mqtt.Client, userdata: Any, msg: mqtt.MQTTMessage) -> None:
            status = parse_shark_status(msg.payload)
            if status:
                found.append(status)
                done.set()

        client = mqtt.Client(callback_api_version=mqtt.CallbackAPIVersion.VERSION2, client_id="home-hub-shark")
        client.on_connect = on_connect
        client.on_message = on_message
        try:
            client.connect(host, MQTT_PORT, keepalive=15)
            client.loop_start()
            done.wait(timeout=timeout_s)
        finally:
            client.loop_stop()
            client.disconnect()
        if refused:
            raise ConnectionError(f"Shark refused the connection ({refused[0]})")
        if not found:
            raise TimeoutError(f"No status from the Shark at {host} within {timeout_s:.0f}s")
        return {"name": self.settings.shark_name.strip() or "Vacuum", **found[0]}

    async def refresh(self) -> Dict[str, Any]:
        if not self.is_configured():
            return self.get_cached()
        try:
            vacuum = await asyncio.to_thread(self._lan.poll, self._poll_sync)
            self._latest = {
                "synced_at_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                "error": None,
                "vacuum": vacuum,
            }
        except Exception as exc:
            err_txt = safe_error(exc)
            logger.warning("Shark poll failed: %s", err_txt)
            self._latest = {**self._latest, "error": f"Shark poll failed: {err_txt}"}
        return self.get_cached()
