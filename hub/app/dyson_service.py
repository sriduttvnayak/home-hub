from __future__ import annotations

import asyncio
import base64
import hashlib
import json
import logging
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

import paho.mqtt.client as mqtt

from .config import Settings
from .lan_device import MQTT_PORT, LanDevice
from .safe_errors import safe_error

logger = logging.getLogger("hub.dyson")

# MQTT product type -> the model name printed on the machine
MODEL_NAMES = {"527": "HP04", "527K": "HP07"}


def _encode_dyson_password(raw_or_hashed: str) -> str:
    """Accept either an 8-char Wi-Fi sticker password or an already base64-SHA512 credential."""
    val = raw_or_hashed.strip()
    if len(val) >= 64:
        # Already a base64-encoded SHA-512 hash (88 chars) from MyDyson / libdyson-rest
        return val
    digest = hashlib.sha512(val.encode("utf-8")).digest()
    return base64.b64encode(digest).decode("utf-8")


def _parse_int(val: Any) -> Optional[int]:
    if val is None:
        return None
    s = str(val).strip()
    if not s or s.upper() in ("INIT", "OFF", "NONE", "FAIL", "INV"):
        return None
    try:
        return int(s)
    except ValueError:
        try:
            return int(float(s))
        except ValueError:
            return None


def _kelvin10_to_f(val: Any) -> Optional[int]:
    """Dyson reports temperatures in 0.1 Kelvin (e.g. '2953' -> 295.3 K -> 72°F)."""
    k10 = _parse_int(val)
    if k10 is None or k10 <= 0:
        return None
    c = (k10 / 10.0) - 273.15
    return round(c * 9.0 / 5.0 + 32.0)


def parse_dyson_payloads(
    state_msg: Dict[str, Any],
    env_msg: Dict[str, Any],
    name: str = "Dyson HP04",
    serial: str = "",
    product_type: str = "527",
    warn_pct: int = 20,
    critical_pct: int = 10,
) -> Dict[str, Any]:
    """Parse Dyson HP04 CURRENT-STATE and ENVIRONMENTAL-CURRENT-SENSOR-DATA MQTT payloads."""
    ps = state_msg.get("product-state") or {}
    env = env_msg.get("data") or {}

    def _ps(key: str) -> str:
        v = ps.get(key)
        if isinstance(v, list) and v:
            v = v[-1]
        return str(v).strip() if v is not None else ""

    fpwr = _ps("fpwr").upper()
    power = "on" if fpwr == "ON" else "off" if fpwr == "OFF" else "unknown"

    auto_on = _ps("auto").upper() == "ON"
    night_on = _ps("nmod").upper() == "ON"
    mode = "auto" if auto_on else "night" if night_on else "manual"

    fnsp = _ps("fnsp").upper()
    fan_speed_num = _parse_int(fnsp)
    if night_on:
        airflow = "sleep"
    elif fan_speed_num is None:
        airflow = "medium" if power == "on" else "low"
    elif fan_speed_num <= 3:
        airflow = "low"
    elif fan_speed_num <= 6:
        airflow = "medium"
    elif fan_speed_num <= 8:
        airflow = "high"
    else:
        airflow = "turbo"

    hepa_pct = _parse_int(_ps("hflr"))
    carbon_pct = _parse_int(_ps("cflr"))
    pcts = [p for p in (hepa_pct, carbon_pct) if p is not None and 0 <= p <= 100]
    filter_life_pct = min(pcts) if pcts else None

    filter_status = "unknown"
    if filter_life_pct is not None:
        if filter_life_pct <= critical_pct:
            filter_status = "replace_now"
        elif filter_life_pct <= warn_pct:
            filter_status = "replace_soon"
        else:
            filter_status = "ok"

    hmod = _ps("hmod").upper()
    heat_mode = "on" if hmod == "HEAT" else "off"
    heat_target_f = _kelvin10_to_f(_ps("hmax"))
    oscillation = "on" if _ps("oson").upper() == "ON" else "off"

    temp_f = _kelvin10_to_f(env.get("tact"))
    humidity_pct = _parse_int(env.get("hact"))
    pm25 = _parse_int(env.get("pm25"))
    pm10 = _parse_int(env.get("pm10"))
    voc = _parse_int(env.get("va10"))
    no2 = _parse_int(env.get("noxl"))

    air_quality = "unknown"
    if pm25 is not None:
        if pm25 <= 12:
            air_quality = "good"
        elif pm25 <= 35:
            air_quality = "fair"
        else:
            air_quality = "poor"

    return {
        "brand": "dyson",
        "device_id": serial or "dyson-hp04",
        "name": name or "Dyson HP04",
        "model": f"Dyson {MODEL_NAMES.get(product_type, product_type)}",
        "power": power,
        "mode": mode,
        "airflow": airflow,
        "fan_speed": fan_speed_num if fan_speed_num is not None else ("AUTO" if fnsp == "AUTO" else None),
        "plasma": "off",
        "oscillation": oscillation,
        "heat_mode": heat_mode,
        "heat_target_f": heat_target_f,
        "hepa_filter_pct": hepa_pct,
        "carbon_filter_pct": carbon_pct,
        "filter_life_pct": filter_life_pct,
        "filter_status": filter_status,
        "air_quality": air_quality,
        "pm25": pm25,
        "pm10": pm10,
        "voc": voc,
        "no2": no2,
        "temp_f": temp_f,
        "humidity_pct": humidity_pct,
    }


class DysonService:
    """Polls a local Dyson Pure Hot+Cool (HP04) directly over LAN MQTT (port 1883)."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.cache_file = Path(settings.cache_dir) / "dyson_cache.json"
        self.cache_file.parent.mkdir(parents=True, exist_ok=True)
        self._latest: Optional[Dict[str, Any]] = self._load_cache()
        self._lan = LanDevice(
            "Dyson", self.cache_file.with_name("dyson_location.json"), settings.dyson_host, settings.dyson_serial
        )

    @property
    def mac(self) -> str:
        return self._lan.mac

    def is_configured(self) -> bool:
        return bool(
            self.settings.dyson_host.strip()
            and self.settings.dyson_serial.strip()
            and self.settings.dyson_credential.strip()
        )

    def _load_cache(self) -> Optional[Dict[str, Any]]:
        if self.cache_file.exists():
            try:
                return json.loads(self.cache_file.read_text(encoding="utf-8"))
            except Exception:
                return None
        return None

    def get_cached(self) -> Dict[str, Any]:
        if self._latest:
            out = dict(self._latest)
            out["configured"] = self.is_configured()
            return out
        return {
            "configured": self.is_configured(),
            "synced_at_utc": None,
            "error": None,
            "devices": [],
        }

    def _poll_sync(self, host: str, timeout_s: float = 6.0) -> Dict[str, Any]:
        serial = self.settings.dyson_serial.strip()
        ptype = self.settings.dyson_product_type.strip() or "527"
        password = _encode_dyson_password(self.settings.dyson_credential)
        status_topic = f"{ptype}/{serial}/status/current"
        cmd_topic = f"{ptype}/{serial}/command"

        state_msg: Dict[str, Any] = {}
        env_msg: Dict[str, Any] = {}
        conn_error: List[str] = []
        done_event = threading.Event()
        got_state = threading.Event()
        got_env = threading.Event()

        def on_connect(client: mqtt.Client, userdata: Any, flags: Any, rc: Any, props: Any = None) -> None:
            if rc != 0:
                conn_error.append(f"MQTT connect failed (rc={rc})")
                done_event.set()
                return
            client.subscribe(status_topic)
            now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
            client.publish(cmd_topic, json.dumps({"msg": "REQUEST-CURRENT-STATE", "time": now_iso}))
            client.publish(
                cmd_topic,
                json.dumps({"msg": "REQUEST-PRODUCT-ENVIRONMENT-CURRENT-SENSOR-DATA", "time": now_iso}),
            )

        def on_message(client: mqtt.Client, userdata: Any, msg: mqtt.MQTTMessage) -> None:
            try:
                payload = json.loads(msg.payload.decode("utf-8"))
            except Exception:
                return
            mtype = payload.get("msg")
            if mtype == "CURRENT-STATE":
                state_msg.update(payload)
                got_state.set()
            elif mtype == "ENVIRONMENTAL-CURRENT-SENSOR-DATA":
                env_msg.update(payload)
                got_env.set()
            if got_state.is_set() and got_env.is_set():
                done_event.set()

        client = mqtt.Client(
            callback_api_version=mqtt.CallbackAPIVersion.VERSION2,
            client_id=f"home-hub-dyson-{serial[-6:]}",
        )
        client.username_pw_set(serial, password)
        client.on_connect = on_connect
        client.on_message = on_message

        try:
            client.connect(host, MQTT_PORT, keepalive=15)
            client.loop_start()
            done_event.wait(timeout=timeout_s)
        finally:
            try:
                client.loop_stop()
                client.disconnect()
            except Exception:
                pass

        if conn_error:
            raise RuntimeError(conn_error[0])
        if not state_msg and not env_msg:
            raise TimeoutError(f"No MQTT response from Dyson at {host}:1883 within {timeout_s:.0f}s")

        return parse_dyson_payloads(
            state_msg=state_msg,
            env_msg=env_msg,
            name=self.settings.dyson_name,
            serial=serial,
            product_type=ptype,
            warn_pct=self.settings.winix_warn_pct,
            critical_pct=self.settings.winix_critical_pct,
        )

    async def refresh(self) -> Dict[str, Any]:
        if not self.is_configured():
            return self.get_cached()
        try:
            device = await asyncio.to_thread(self._lan.poll, self._poll_sync)
            payload = {
                "configured": True,
                "synced_at_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                "error": None,
                "devices": [device],
            }
            self._latest = payload
            try:
                self.cache_file.write_text(json.dumps(payload), encoding="utf-8")
            except Exception:
                pass
            return payload
        except Exception as exc:
            err_txt = safe_error(exc)
            logger.warning("Dyson poll failed: %s", err_txt)
            prev = self.get_cached()
            prev["error"] = f"Dyson poll failed: {err_txt}"
            self._latest = prev
            return prev
