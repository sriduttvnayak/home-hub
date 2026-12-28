from __future__ import annotations

import asyncio
import logging
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, Optional

from .config import Settings

logger = logging.getLogger("hub.wyze")

WYZE_KEY_LIFETIME_DAYS = 365
WYZE_KEY_WARN_DAYS = 30
_AUTH_ERROR_MARKERS = (
    "401",
    "403",
    "invalid apikey",
    "invalid api key",
    "apikey expired",
    "api key expired",
    "key expired",
    "expired",
    "unauthorized",
    "forbidden",
    "authentication",
    "access denied",
    "invalid credentials",
    "invalid username or password",
)


class PlugNotFoundError(RuntimeError):
    """WYZE_PLUG_NAME is set but matches no plug on the account."""


def is_auth_or_expiry_error(exc: Exception) -> bool:
    """True when an exception indicates an expired/revoked/invalid Wyze API key or login failure."""
    if isinstance(exc, PlugNotFoundError):  # message contains plug names, which could look like markers
        return False
    msg = str(exc or "").lower()
    if not msg:
        return False
    # Transient session/access token errors should still retry once, not hard-fail the API key
    if "accesstoken" in msg or "access token" in msg or "access_token" in msg:
        return False
    return any(marker in msg for marker in _AUTH_ERROR_MARKERS)


def is_rate_limited(exc: Exception) -> bool:
    """True when Wyze is refusing requests because there were too many (HTTP 429)."""
    status = getattr(getattr(exc, "response", None), "status_code", None)
    return status == 429 or "too many requests" in str(exc).lower()


def _read_is_on(plug: Any) -> Optional[bool]:
    """Real switch state, or None if the SDK didn't parse one (its own `is_on` reports that as False)."""
    prop = getattr(plug, "switch_state", None)
    value = getattr(prop, "value", None)
    return None if value is None else bool(value)


def compute_key_expiry(
    created_date_str: str,
    today: Optional[date] = None,
    lifetime_days: int = WYZE_KEY_LIFETIME_DAYS,
    warn_days: int = WYZE_KEY_WARN_DAYS,
) -> Dict[str, Any]:
    """Compute Wyze API key expiration (default 365 days from generation)."""
    raw = (created_date_str or "").strip()
    if not raw:
        return {"key_expires_on": None, "key_days_remaining": None, "key_status": "unknown"}
    try:
        created = date.fromisoformat(raw)
    except ValueError:
        return {"key_expires_on": None, "key_days_remaining": None, "key_status": "unknown"}
    ref = today or datetime.now(timezone.utc).date()
    expires = created + timedelta(days=lifetime_days)
    days_left = (expires - ref).days
    if days_left <= 0:
        status = "expired"
    elif days_left <= warn_days:
        status = "expiring_soon"
    else:
        status = "ok"
    return {
        "key_expires_on": expires.isoformat(),
        "key_days_remaining": days_left,
        "key_status": status,
    }


class WyzePlugService:
    """Controls a Wyze Smart Plug for 40%–70% iPad Pro kiosk battery cycling."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self._lock = asyncio.Lock()
        self._client: Any = None
        self._plug_mac: Optional[str] = None
        self._plug_model: Optional[str] = None
        self._plug_name: Optional[str] = None
        self._state: Dict[str, Any] = {
            "configured": self.is_configured(),
            "plug_name": settings.wyze_plug_name or None,
            "is_on": None,
            "is_online": None,
            "battery_pct": None,
            "last_action": None,
            "last_action_utc": None,
            "state_checked_utc": None,
            "auth_expired": False,
            "error": None,
        }

    def is_configured(self) -> bool:
        return bool(
            self.settings.wyze_email.strip()
            and self.settings.wyze_password.strip()
            and self.settings.wyze_key_id.strip()
            and self.settings.wyze_api_key.strip()
        )

    def get_cached(self) -> Dict[str, Any]:
        out = dict(self._state)
        out["configured"] = self.is_configured()
        out.update(compute_key_expiry(self.settings.wyze_key_created_date))
        return out

    def _login_and_find_plug_sync(self) -> None:
        from wyze_sdk import Client

        resp = Client().login(
            email=self.settings.wyze_email.strip(),
            password=self.settings.wyze_password.strip(),
            key_id=self.settings.wyze_key_id.strip(),
            api_key=self.settings.wyze_api_key.strip(),
        )
        token = resp.get("access_token") if isinstance(resp, dict) else getattr(resp, "data", {}).get("access_token")
        if not token:
            raise RuntimeError("Wyze login did not return an access_token")
        client = Client(token=token)
        plugs = client.plugs.list()
        if not plugs:
            raise RuntimeError("No Wyze Smart Plugs found on this account")

        target_name = self.settings.wyze_plug_name.strip().lower()
        chosen = None
        if target_name:
            for p in plugs:
                if (getattr(p, "nickname", "") or "").strip().lower() == target_name:
                    chosen = p
                    break
            if chosen is None:
                # Never fall back to another plug: it could power something unrelated on or off
                available = ", ".join(f"'{getattr(p, 'nickname', None) or p.mac}'" for p in plugs)
                raise PlugNotFoundError(
                    f"No plug named '{self.settings.wyze_plug_name.strip()}' — "
                    f"set WYZE_PLUG_NAME to one of: {available}"
                )
        else:
            chosen = plugs[0]

        self._client = client
        self._plug_mac = chosen.mac
        self._plug_model = chosen.product.model
        self._plug_name = getattr(chosen, "nickname", None) or chosen.mac
        self._state["plug_name"] = self._plug_name
        self._state["is_on"] = _read_is_on(chosen)
        self._state["is_online"] = bool(getattr(chosen, "is_online", True))

    def _ensure_client_sync(self) -> None:
        if self._client is None or not self._plug_mac or not self._plug_model:
            self._login_and_find_plug_sync()

    def _set_power_sync(self, turn_on: bool) -> Dict[str, Any]:
        for attempt in range(2):
            try:
                self._ensure_client_sync()
                if turn_on:
                    self._client.plugs.turn_on(
                        device_mac=self._plug_mac,
                        device_model=self._plug_model,
                    )
                else:
                    self._client.plugs.turn_off(
                        device_mac=self._plug_mac,
                        device_model=self._plug_model,
                    )
                return {
                    "plug_name": self._plug_name,
                    "is_on": turn_on,
                    "is_online": True,
                }
            except PlugNotFoundError:
                raise  # retrying cannot fix a misconfigured name
            except Exception as exc:
                if is_rate_limited(exc):
                    raise  # an immediate retry is another login and prolongs the block
                if is_auth_or_expiry_error(exc):
                    self._client = None
                    raise exc
                if attempt == 0:
                    # Transient session token may have expired — reset client and retry once
                    self._client = None
                    continue
                raise exc
        raise RuntimeError("Unreachable")

    def _refresh_status_sync(self) -> Dict[str, Any]:
        for attempt in range(2):
            try:
                self._ensure_client_sync()
                # wyze-sdk 2.3.x only parses the switch state from list(); 2.2.x only from info()
                info = next((p for p in self._client.plugs.list() if p.mac == self._plug_mac), None)
                if info is None:
                    raise RuntimeError("Wyze plug is no longer on this account")
                is_on = _read_is_on(info)
                if is_on is None:
                    is_on = _read_is_on(self._client.plugs.info(device_mac=self._plug_mac))
                return {
                    "plug_name": getattr(info, "nickname", None) or self._plug_name,
                    "is_on": is_on,
                    "is_online": bool(getattr(info, "is_online", True)),
                }
            except PlugNotFoundError:
                raise  # retrying cannot fix a misconfigured name
            except Exception as exc:
                if is_rate_limited(exc):
                    raise  # an immediate retry is another login and prolongs the block
                if is_auth_or_expiry_error(exc):
                    self._client = None
                    raise exc
                if attempt == 0:
                    self._client = None
                    continue
                raise exc
        raise RuntimeError("Unreachable")

    async def set_power(
        self,
        turn_on: bool,
        battery_pct: Optional[int] = None,
        source: str = "shortcut",
    ) -> Dict[str, Any]:
        if not self.is_configured():
            self._state["configured"] = False
            self._state["error"] = "Set WYZE_EMAIL, WYZE_PASSWORD, WYZE_KEY_ID, WYZE_API_KEY in .env"
            return self.get_cached()

        async with self._lock:
            try:
                res = await asyncio.to_thread(self._set_power_sync, turn_on)
                now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
                self._state.update(
                    {
                        "configured": True,
                        "plug_name": res["plug_name"],
                        "is_on": res["is_on"],
                        "is_online": res["is_online"],
                        "last_action": f"{'ON' if turn_on else 'OFF'} ({source})",
                        "last_action_utc": now_iso,
                        "state_checked_utc": now_iso,
                        "auth_expired": False,
                        "error": None,
                    }
                )
                if battery_pct is not None:
                    self._state["battery_pct"] = max(0, min(100, int(battery_pct)))
                logger.info("Wyze plug '%s' turned %s (%s)", res["plug_name"], "ON" if turn_on else "OFF", source)
            except Exception as exc:
                if is_auth_or_expiry_error(exc):
                    self._state["auth_expired"] = True
                    msg = f"Wyze API key expired or rejected ({exc}) — regenerate key at developer-api-console.wyze.com"
                    logger.warning("%s", msg)
                    self._state["error"] = msg
                else:
                    logger.warning("Wyze plug control failed: %s", exc)
                    self._state["error"] = str(exc) or type(exc).__name__
            return self.get_cached()

    async def refresh(self) -> Dict[str, Any]:
        if not self.is_configured():
            return self.get_cached()
        async with self._lock:
            try:
                res = await asyncio.to_thread(self._refresh_status_sync)
                self._state.update(
                    {
                        "configured": True,
                        "plug_name": res["plug_name"],
                        "is_on": res["is_on"],
                        "is_online": res["is_online"],
                        "state_checked_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                        "auth_expired": False,
                        "error": None,
                    }
                )
            except Exception as exc:
                if is_auth_or_expiry_error(exc):
                    self._state["auth_expired"] = True
                    msg = f"Wyze API key expired or rejected ({exc}) — regenerate key at developer-api-console.wyze.com"
                    logger.warning("%s", msg)
                    self._state["error"] = msg
                else:
                    logger.warning("Wyze plug status refresh failed: %s", exc)
                    self._state["error"] = str(exc) or type(exc).__name__
            return self.get_cached()
