from __future__ import annotations

import asyncio
import json
import logging
import os
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

import httpx

from .config import Settings
from .private_keys import read_private_key
from .safe_errors import safe_error

logger = logging.getLogger("hub.winix")

WINIX_STATUS_URL = "https://us.api.winix-iot.com/common/event/sttus/devices/{device_id}"

POWER_MAP = {"0": "off", "1": "on"}
MODE_MAP = {"01": "auto", "02": "manual"}
AIRFLOW_MAP = {
    "01": "low",
    "02": "medium",
    "03": "high",
    "05": "turbo",
    "06": "sleep",
}
PLASMA_MAP = {"0": "off", "1": "on"}
AQI_MAP = {"01": "good", "02": "fair", "03": "poor"}


def parse_winix_attributes(
    attrs: Dict[str, Any],
    max_filter_hours: int = 6480,
    warn_pct: int = 20,
    critical_pct: int = 10,
) -> Dict[str, Any]:
    """Parse raw Winix IoT attribute dictionary (A02/A03/A04/A07/A21/S07/S08)."""
    raw_hours = attrs.get("A21")
    hours_used: Optional[int] = None
    if raw_hours is not None and str(raw_hours).strip() != "":
        try:
            hours_used = max(0, int(float(str(raw_hours))))
        except ValueError:
            hours_used = None

    filter_life_pct: Optional[int] = None
    filter_status = "unknown"
    if hours_used is not None and max_filter_hours > 0:
        pct = round((1.0 - (hours_used / float(max_filter_hours))) * 100.0)
        filter_life_pct = max(0, min(100, pct))
        if filter_life_pct <= critical_pct:
            filter_status = "replace_now"
        elif filter_life_pct <= warn_pct:
            filter_status = "replace_soon"
        else:
            filter_status = "ok"

    def _code2(key: str) -> str:
        val = str(attrs.get(key, "")).strip()
        if not val:
            return ""
        try:
            return str(int(float(val))).zfill(2)
        except ValueError:
            return val

    return {
        "power": POWER_MAP.get(str(attrs.get("A02", "")).strip(), "unknown"),
        "mode": MODE_MAP.get(_code2("A03"), "unknown"),
        "airflow": AIRFLOW_MAP.get(_code2("A04"), "unknown"),
        "plasma": PLASMA_MAP.get(str(attrs.get("A07", "")).strip(), "unknown"),
        "air_quality": AQI_MAP.get(_code2("S07"), "unknown"),
        "air_qvalue": str(attrs.get("S08")) if attrs.get("S08") is not None else None,
        "filter_hours_used": hours_used,
        "filter_max_hours": max_filter_hours,
        "filter_life_pct": filter_life_pct,
        "filter_status": filter_status,
    }


WINIX_MOBILE_BASE = "https://us.mobile.winix-iot.com"
WINIX_MOBILE_HEADERS = {
    "Content-Type": "application/octet-stream",
    "Accept": "application/octet-stream",
    "User-Agent": "Dart/3.11 (dart:io)",
}
WINIX_COGNITO_CLIENT_ID = "5rjk59c5tt7k9g8gpj0vd2qfg9"
WINIX_COGNITO_USER_POOL_ID = "us-east-1_Ofd50EosD"
WINIX_COGNITO_IDENTITY_POOL_ID = "us-east-1:84008e15-d6af-4698-8646-66d05c1abe8b"
WINIX_MOBILE_META = {
    "osType": "android",
    "osVersion": "29",
    "mobileLang": "en",
    "appVersion": "1.5.7",
    "mobileModel": "SM-G988B",
}


def _winix_cipher() -> Any:
    from Crypto.Cipher import AES

    key, iv = (bytes.fromhex(read_private_key(name)) for name in ("winix_aes_key.txt", "winix_aes_iv.txt"))
    return AES.new(key, AES.MODE_CBC, iv)


def _winix_encrypt(payload: Dict[str, Any]) -> bytes:
    from Crypto.Cipher import AES
    from Crypto.Util.Padding import pad

    cipher = _winix_cipher()
    return cipher.encrypt(pad(json.dumps(payload).encode("utf-8"), AES.block_size))


def _winix_decrypt(ciphertext: bytes) -> Dict[str, Any]:
    from Crypto.Cipher import AES
    from Crypto.Util.Padding import unpad

    cipher = _winix_cipher()
    raw = unpad(cipher.decrypt(ciphertext), AES.block_size).decode("utf-8")
    return json.loads(raw)


def _winix_mobile_rpc(endpoint: str, payload: Dict[str, Any]) -> Dict[str, Any]:
    import requests

    resp = requests.post(
        f"{WINIX_MOBILE_BASE}/{endpoint}",
        headers=WINIX_MOBILE_HEADERS,
        data=_winix_encrypt(payload),
        timeout=15.0,
    )
    data: Dict[str, Any] = {}
    try:
        data = _winix_decrypt(resp.content)
    except Exception:
        pass
    if resp.status_code != 200:
        raise RuntimeError(f"Winix RPC {endpoint} failed ({resp.status_code}): {data or resp.text[:160]}")
    return data


_LOCALE_PATCHED = False


def _ensure_safe_setlocale() -> None:
    """python:3.12-slim only ships C/POSIX locale; warrant_lite calls locale.setlocale('en_US')."""
    global _LOCALE_PATCHED
    if _LOCALE_PATCHED:
        return
    import locale

    orig_setlocale = locale.setlocale

    def _safe_setlocale(category, loc=None):
        try:
            return orig_setlocale(category, loc)
        except locale.Error:
            return orig_setlocale(category, "C")

    locale.setlocale = _safe_setlocale
    _LOCALE_PATCHED = True


def _write_private_json(target: Path, payload: Dict[str, Any]) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    tmp = target.with_suffix(".tmp")
    tmp.unlink(missing_ok=True)
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(payload, f)
    os.replace(tmp, target)


def _discover_winix_devices_sync(
    username: str,
    password: str,
    token_file: Path,
) -> List[Dict[str, Any]]:
    """Authenticate with Winix Cognito (2026 public client + v1.5.7 AES RPC) and list devices."""
    import boto3
    from botocore import UNSIGNED
    from botocore.client import Config
    from winix import WinixAccount, auth as winix_auth

    _ensure_safe_setlocale()

    # Winix rotated their Cognito app client on 2026-04-16 to a public client (no secret).
    winix_auth.COGNITO_APP_CLIENT_ID = WINIX_COGNITO_CLIENT_ID
    winix_auth.COGNITO_CLIENT_SECRET_KEY = None

    unsigned_cfg = Config(signature_version=UNSIGNED)
    idp = boto3.client("cognito-idp", config=unsigned_cfg, region_name="us-east-1")
    identity_client = boto3.client("cognito-identity", config=unsigned_cfg, region_name="us-east-1")

    auth_resp = None
    if token_file.exists():
        try:
            saved = json.loads(token_file.read_text(encoding="utf-8"))
            if saved.get("user_id") and saved.get("refresh_token"):
                refreshed = idp.initiate_auth(
                    ClientId=WINIX_COGNITO_CLIENT_ID,
                    AuthFlow="REFRESH_TOKEN",
                    AuthParameters={"REFRESH_TOKEN": saved["refresh_token"]},
                )["AuthenticationResult"]
                auth_resp = winix_auth.WinixAuthResponse(
                    user_id=saved["user_id"],
                    access_token=refreshed["AccessToken"],
                    refresh_token=saved["refresh_token"],
                    id_token=refreshed["IdToken"],
                )
        except Exception as exc:
            logger.info("Winix token refresh failed, re-authenticating: %s", safe_error(exc))
            auth_resp = None

    if auth_resp is None:
        auth_resp = winix_auth.login(username, password)

    _write_private_json(
        token_file,
        {
            "user_id": getattr(auth_resp, "user_id", ""),
            "access_token": getattr(auth_resp, "access_token", ""),
            "refresh_token": getattr(auth_resp, "refresh_token", ""),
            "id_token": getattr(auth_resp, "id_token", ""),
        },
    )

    access_token = auth_resp.access_token
    uuid = WinixAccount(access_token).get_uuid()
    login_key = f"cognito-idp.us-east-1.amazonaws.com/{WINIX_COGNITO_USER_POOL_ID}"
    identity_id = identity_client.get_id(
        IdentityPoolId=WINIX_COGNITO_IDENTITY_POOL_ID,
        Logins={login_key: auth_resp.id_token},
    )["IdentityId"]

    # v1.5.7 session establishment: registerUser -> init -> checkAccessToken -> getDeviceInfoList
    _winix_mobile_rpc(
        "registerUser",
        {"accessToken": access_token, "uuid": uuid, "email": username, "identityId": identity_id, **WINIX_MOBILE_META},
    )
    _winix_mobile_rpc("init", {"accessToken": access_token, "uuid": uuid, "region": "US"})
    _winix_mobile_rpc(
        "checkAccessToken",
        {"accessToken": access_token, "uuid": uuid, "identityId": identity_id, **WINIX_MOBILE_META},
    )
    dev_resp = _winix_mobile_rpc("getDeviceInfoList", {"accessToken": access_token, "uuid": uuid})

    devices: List[Dict[str, Any]] = []
    for item in dev_resp.get("deviceInfoList") or []:
        devices.append(
            {
                "device_id": item.get("deviceId", ""),
                "mac": item.get("mac", ""),
                "alias": item.get("deviceAlias") or item.get("modelName") or "Winix Purifier",
                "model": item.get("modelName", ""),
                "filter_replace_date": item.get("filterReplaceDate"),
            }
        )
    return devices


def _shown_names(setting: str) -> Dict[str, str]:
    """Parse WINIX_NAMES ("Bed Room=Guest room; Hall=Entry") into {lower-case app name: name to show}."""
    pairs = (part.split("=", 1) for part in setting.split(";") if "=" in part)
    return {old.strip().lower(): new.strip() for old, new in pairs if new.strip()}


# Listing devices takes a six-call sign-in; reading their status takes one call each and no sign-in
DEVICE_LIST_TTL_S = 24 * 3600
DEVICE_LIST_RECHECK_S = 3600  # sooner when a purifier stops answering


class WinixService:
    """Polls Winix Smart Wi-Fi air purifiers for filter life % and live air quality."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.cache_dir = Path(settings.cache_dir)
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        self.cache_file = self.cache_dir / "winix_cache.json"
        self.token_file = self.cache_dir / "winix_auth.json"
        self._latest: Optional[Dict[str, Any]] = self._load_cache()
        self._stubs: List[Dict[str, Any]] = []
        self._stubs_at = 0.0
        self._stubs_suspect = False

    def _load_cache(self) -> Optional[Dict[str, Any]]:
        if self.cache_file.exists():
            try:
                return json.loads(self.cache_file.read_text(encoding="utf-8"))
            except Exception:
                return None
        return None

    def _save_cache(self, payload: Dict[str, Any]) -> None:
        try:
            self.cache_file.write_text(json.dumps(payload), encoding="utf-8")
        except Exception as exc:
            logger.warning("Could not save Winix cache: %s", exc)

    def is_configured(self) -> bool:
        return bool(self.settings.winix_username.strip() and self.settings.winix_password.strip())

    def get_cached(self) -> Dict[str, Any]:
        if not self.is_configured():
            return {
                "configured": False,
                "synced_at_utc": None,
                "devices": [],
                "error": None,
            }
        if self._latest:
            return self._latest
        return {
            "configured": True,
            "synced_at_utc": None,
            "devices": [],
            "error": None,
        }

    async def _get_device_stubs(self, rediscover: bool) -> List[Dict[str, Any]]:
        age = time.monotonic() - self._stubs_at
        max_age = DEVICE_LIST_RECHECK_S if self._stubs_suspect else DEVICE_LIST_TTL_S
        if rediscover or not self._stubs or age >= max_age:
            self._stubs = await asyncio.to_thread(
                _discover_winix_devices_sync,
                self.settings.winix_username.strip(),
                self.settings.winix_password.strip(),
                self.token_file,
            )
            names = _shown_names(self.settings.winix_names)
            for stub in self._stubs:
                stub["alias"] = names.get(stub["alias"].strip().lower(), stub["alias"])
            self._stubs_at = time.monotonic()
        return self._stubs

    async def refresh(self, rediscover: bool = False) -> Dict[str, Any]:
        """Read every purifier's status; `rediscover` also re-lists the account's devices."""
        if not self.is_configured():
            payload = {
                "configured": False,
                "synced_at_utc": None,
                "devices": [],
                "error": None,
            }
            self._latest = payload
            return payload

        try:
            stubs = await self._get_device_stubs(rediscover)
        except Exception as exc:
            logger.warning("Winix account sync failed: %s", safe_error(exc))
            fallback = dict(self._latest) if self._latest else {
                "configured": True,
                "synced_at_utc": None,
                "devices": [],
            }
            fallback["configured"] = True
            fallback["stale"] = True  # these readings are from an earlier sync
            fallback["error"] = f"Winix login/device list failed: {safe_error(exc)}"
            self._latest = fallback
            return fallback

        devices_out: List[Dict[str, Any]] = []
        errors: List[str] = []
        no_data = False

        async with httpx.AsyncClient(timeout=15.0) as client:
            for stub in stubs:
                dev_id = stub["device_id"]
                parsed = parse_winix_attributes(
                    {},
                    max_filter_hours=self.settings.winix_max_filter_hours,
                    warn_pct=self.settings.winix_warn_pct,
                    critical_pct=self.settings.winix_critical_pct,
                )
                try:
                    resp = await client.get(WINIX_STATUS_URL.format(device_id=dev_id))
                    resp.raise_for_status()
                    body = resp.json().get("body") or {}
                    data_list = body.get("data") or []
                    no_data = no_data or not data_list
                    attrs = (data_list[0].get("attributes") or {}) if data_list else {}
                    parsed = parse_winix_attributes(
                        attrs,
                        max_filter_hours=self.settings.winix_max_filter_hours,
                        warn_pct=self.settings.winix_warn_pct,
                        critical_pct=self.settings.winix_critical_pct,
                    )
                except Exception as exc:
                    errors.append(f"{stub['alias']}: {safe_error(exc)}")
                    logger.warning("Winix status fetch failed for %s: %s", stub["alias"], safe_error(exc))

                devices_out.append({**stub, **parsed})

        self._stubs_suspect = bool(errors) or no_data

        # Sort lowest filter remaining first so urgent replacements surface at the top
        devices_out.sort(
            key=lambda d: (
                d["filter_life_pct"] if d["filter_life_pct"] is not None else 999,
                (d["alias"] or "").lower(),
            )
        )

        payload = {
            "configured": True,
            "synced_at_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "devices": devices_out,
            "error": "; ".join(errors) if errors else None,
        }
        self._latest = payload
        self._save_cache(payload)
        return payload


async def _cli_main() -> None:
    from .config import settings

    svc = WinixService(settings)
    if not svc.is_configured():
        print("Set WINIX_USERNAME and WINIX_PASSWORD in .env first.")
        return
    data = await svc.refresh()
    print(json.dumps(data, indent=2))


if __name__ == "__main__":
    asyncio.run(_cli_main())
