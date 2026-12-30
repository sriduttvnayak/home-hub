"""Reads a Lennox iComfort thermostat through Lennox's cloud. Read only: it never changes a setting.

Lennox has no public API. These are the calls of Lennox's own app, as worked out by
https://github.com/PeteRager/lennoxs30api, with its app certificate (the same for everyone) in private_keys/, not in git.
The M30 has no local connection. Sign in once with `python -m app.lennox_login` in the hub container.
"""
from __future__ import annotations

import asyncio
import json
import logging
import random
import re
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

import httpx

from .config import Settings
from .private_keys import read_private_key
from .safe_errors import safe_error

logger = logging.getLogger("hub.lennox")

HOST = "https://{}.prod4.myicomfort.com"
AUTHENTICATE_URL = HOST.format("gatewaymobile") + "/v1/mobile/authenticate"
LOGIN_URL = HOST.format("gatewaymobile") + "/v2/user/login"
REQUEST_URL = HOST.format("requestdataapimobile") + "/v1/messages/requestData"
RETRIEVE_URL = HOST.format("retrieveapimobile") + "/v1/messages/retrieve"
APP_HEADERS = {
    "app-gen-supported": "u-app", "app-os": "ios", "app-os-version": "26.6.1", "app-version": "4.75.0033",
    "device": "tablet", "request-channel": "mobileapp", "accept": "*/*", "accept-language": "en-US;q=1",
    "user-agent": "lx_ic3_mobile_appstore/4.75.0033 (iPad; iOS 26.6.1; Scale/2.00)", "content-type": "application/json",
}
_MAC_RE = re.compile(r"(?:[0-9a-f]{2}[:-]?){5}[0-9a-f]{2}", re.IGNORECASE)


class LoginRejected(Exception):
    """Lennox did not accept the email and password."""


def new_app_id() -> str:
    """Lennox expects each app to keep one id, so make it once and save it with the login."""
    return f"mapp0{random.randrange(10**18):018d}"


def _merge(into: Dict[str, Any], new: Dict[str, Any]) -> None:
    for key, value in new.items():
        if isinstance(value, dict) and isinstance(into.get(key), dict):
            _merge(into[key], value)
        else:
            into[key] = value


def _number(value: Any) -> Optional[int]:
    return round(value) if isinstance(value, (int, float)) and not isinstance(value, bool) else None


def parse_zone(status: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """One zone's readings, or None without a temperature. Outdoor temperature is left out: it is made up without a sensor."""
    temp = _number(status.get("temperature"))
    if temp is None:
        return None
    period = status.get("period") or {}
    mode = str(period.get("systemMode") or "unknown")
    return {
        "temp_f": temp,
        "humidity_pct": _number(status.get("humidity")),
        "operation": str(status.get("tempOperation") or "unknown"),  # heating, cooling or off
        "mode": mode,
        "heat_to_f": _number(period.get("hsp")) if "heat" in mode else None,
        "cool_to_f": _number(period.get("csp")) if "cool" in mode else None,
    }


def find_mac(node: Any) -> str:
    """The first value stored under a key that names a MAC address."""
    if isinstance(node, dict):
        for key, value in node.items():
            if "mac" in key.lower() and isinstance(value, str) and _MAC_RE.fullmatch(value.strip()):
                digits = re.sub(r"[^0-9a-f]", "", value.lower())
                return ":".join(digits[i:i + 2] for i in range(0, 12, 2))
    children = node.values() if isinstance(node, dict) else node if isinstance(node, list) else ()
    return next((mac for mac in map(find_mac, children) if mac), "")


class LennoxCloud:
    """One signed-in connection. Signs in again by itself when Lennox ends the session."""

    def __init__(self, email: str, password: str, app_id: str, transport: Optional[httpx.AsyncBaseTransport] = None, wait_s: float = 1.5) -> None:
        self._email, self._password, self._app_id = email, password, app_id
        self._transport, self._wait_s = transport, wait_s
        self._headers: Dict[str, str] = {}
        self._system = ""
        self._status: Dict[str, Any] = {}
        self.mac = ""

    async def _login(self, http: httpx.AsyncClient) -> None:
        cert = read_private_key("lennox_app_cert.txt")
        for _ in range(3):  # Lennox's own app retries this step too
            r = await http.post(AUTHENTICATE_URL, content=cert, headers=APP_HEADERS)
            if r.status_code == 200:
                break
        r.raise_for_status()
        token = r.json()["serverAssigned"]["security"]["certificateToken"]["encoded"]
        r = await http.post(
            LOGIN_URL, headers={**APP_HEADERS, "authorization": token, "content-type": "application/x-www-form-urlencoded"},
            data={"username": self._email, "password": self._password, "grant_type": "password", "applicationid": self._app_id})
        if r.status_code in (400, 401, 403):
            raise LoginRejected(f"Lennox did not accept the login ({r.status_code})")
        r.raise_for_status()
        reply = r.json()
        systems = [s["sysId"] for home in reply["readyHomes"]["homes"] for s in home["systems"]]
        if not systems:
            raise RuntimeError("No thermostat on this Lennox account")
        self._system = systems[0]
        self._headers = {**APP_HEADERS, "authorization": reply["ServerAssignedRoot"]["serverAssigned"]["security"]["userToken"]["encoded"]}

    async def _request(self, http: httpx.AsyncClient, paths: str) -> httpx.Response:
        body = {"MessageType": "RequestData", "SenderID": f"{self._app_id}_{self._email}", "MessageID": str(uuid.uuid4()),
                "TargetID": self._system, "AdditionalParameters": {"JSONPath": paths}}
        return await http.post(REQUEST_URL, content=json.dumps(body), headers=self._headers)

    def _take(self, messages: List[Dict[str, Any]]) -> bool:
        """Keep the newest status of the first zone; True when one was in these messages."""
        got = False
        for message in messages:
            if (message.get("SenderId") or message.get("SenderID")) != self._system:
                continue
            data = message.get("Data") or {}
            self.mac = self.mac or find_mac(data)
            for zone in data.get("zones") or []:
                if zone.get("id") == 0 and isinstance(zone.get("status"), dict):
                    _merge(self._status, zone["status"])
                    got = True
        return got

    async def read(self) -> Dict[str, Any]:
        async with httpx.AsyncClient(timeout=20, transport=self._transport) as http:
            fresh = not self._headers
            if fresh:
                await self._login(http)
            r = await self._request(http, "1;/zones;")
            if r.status_code in (401, 403) and not fresh:  # the session ended
                await self._login(http)
                fresh = True
                r = await self._request(http, "1;/zones;")
            r.raise_for_status()
            if fresh:
                await self._request(http, "1;/interfaces;/devices;/system;")  # may hold the MAC; fine without an answer
            # Lennox queues the answers, oldest first: read until the queue is empty so the newest reading wins
            got, last = False, None
            for _ in range(20):
                r = await http.get(RETRIEVE_URL, headers=self._headers, params={
                    "direction": "Oldest-to-Newest", "messageCount": "10", "startTime": "1", "LongPollingTimeout": "0"})
                if r.status_code in (401, 403):
                    self._headers = {}
                    break
                messages = r.json().get("messages") or [] if r.status_code == 200 else []
                if messages and messages != last:
                    got, last = self._take(messages) or got, messages
                    continue
                if got:
                    break
                await asyncio.sleep(self._wait_s)
        zone = parse_zone(self._status) if got else None
        if not zone:
            raise TimeoutError("The thermostat sent no reading")
        return zone


class LennoxService:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.login_file = Path(settings.cache_dir) / "lennox_login.json"  # private to the hub, never in git or .env
        self._cloud: Optional[LennoxCloud] = None
        self._login_mtime: Optional[float] = None
        self._rejected = False
        self._latest: Dict[str, Any] = {"synced_at_utc": None, "error": None, "thermostat": None}

    @property
    def mac(self) -> str:
        return self._cloud.mac if self._cloud else ""

    def is_configured(self) -> bool:
        return self.login_file.exists()

    def get_cached(self) -> Dict[str, Any]:
        return {"configured": self.is_configured(), "login_rejected": self._rejected, **self._latest}

    def _load_login(self) -> None:
        """(Re)connect when the saved login is new."""
        mtime = self.login_file.stat().st_mtime
        if self._cloud and mtime == self._login_mtime:
            return
        saved = json.loads(self.login_file.read_text(encoding="utf-8"))
        self._cloud = LennoxCloud(saved["email"], saved["password"], saved["app_id"])
        self._login_mtime, self._rejected = mtime, False

    async def refresh(self) -> Dict[str, Any]:
        if not self.is_configured():
            return self.get_cached()
        try:
            self._load_login()
            if self._rejected:  # repeating a refused login could lock the Lennox account; wait for a new one
                return self.get_cached()
            zone = await self._cloud.read()
            self._latest = {
                "synced_at_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                "error": None,
                "thermostat": {"name": self.settings.lennox_name.strip() or "Thermostat", **zone},
            }
        except Exception as exc:
            self._rejected = isinstance(exc, LoginRejected)
            reason = f"unexpected answer ({type(exc).__name__})" if isinstance(exc, (KeyError, ValueError, TypeError)) else safe_error(exc)
            logger.warning("Lennox read failed: %s", reason)
            self._latest = {**self._latest, "error": f"Lennox: {reason}"}
        return self.get_cached()
