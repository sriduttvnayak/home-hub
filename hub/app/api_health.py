from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from .config import Settings


def _age_seconds(iso_utc: Optional[str], now: datetime) -> Optional[int]:
    if not iso_utc:
        return None
    try:
        dt = datetime.strptime(iso_utc, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
        return max(0, int((now - dt).total_seconds()))
    except Exception:
        return None


def _is_auth_text(text: Optional[str]) -> bool:
    if not text:
        return False
    low = text.lower()
    return any(tok in low for tok in ("401", "403", "expired", "invalid key", "invalid apikey", "unauthorized", "forbidden", "credentials"))


def build_integrations_health(
    settings: Settings,
    calendar_data: Dict[str, Any],
    weather_data: Dict[str, Any],
    stocks_data: Dict[str, Any],
    commute_data: Dict[str, Any],
    winix_data: Dict[str, Any],
    dyson_data: Dict[str, Any],
    shark_data: Dict[str, Any],
    lennox_data: Dict[str, Any],
    wyze_data: Dict[str, Any],
    now_utc: Optional[datetime] = None,
) -> Dict[str, Any]:
    """Build a secret-free health report for all 3rd-party APIs and API keys."""
    now = now_utc or datetime.now(timezone.utc)
    checks: List[Dict[str, Any]] = []

    def _add(
        service: str,
        status: str,
        key_configured: Optional[bool],
        synced_at_utc: Optional[str],
        detail: str,
        key_expires_on: Optional[str] = None,
        key_days_remaining: Optional[int] = None,
    ) -> None:
        checks.append(
            {
                "service": service,
                "status": status,  # "ok" | "warn" | "error" | "unconfigured"
                "key_configured": key_configured,
                "synced_at_utc": synced_at_utc,
                "age_seconds": _age_seconds(synced_at_utc, now),
                "key_expires_on": key_expires_on,
                "key_days_remaining": key_days_remaining,
                "detail": detail,
            }
        )

    # 1. Open-Meteo Weather & AQI (no API key)
    w_sync = weather_data.get("synced_at_utc")
    w_age = _age_seconds(w_sync, now)
    if not w_sync:
        _add("weather", "warn", None, None, "No sync yet (Open-Meteo)")
    elif w_age is not None and w_age > 6 * 3600:
        _add("weather", "warn", None, w_sync, f"Stale weather data ({w_age // 60}m old)")
    else:
        aqi_ok = bool(weather_data.get("aqi"))
        _add("weather", "ok" if aqi_ok else "warn", None, w_sync, "Open-Meteo OK" if aqi_ok else "Weather OK, AQI missing")

    # 2. Google / iCloud Calendars (.ics / CalDAV)
    c_sync = calendar_data.get("synced_at_utc")
    c_err = "; ".join(str(e) for e in (calendar_data.get("errors") or []))
    c_demo = bool(calendar_data.get("demo_mode"))
    if c_err:
        _add("calendar", "error" if _is_auth_text(c_err) else "warn", True, c_sync, c_err)
    elif c_demo:
        _add("calendar", "unconfigured", False, c_sync, "Demo mode (configure config/calendars.yaml)")
    elif not c_sync:
        _add("calendar", "warn", True, None, "No calendar sync yet")
    else:
        _add("calendar", "ok", True, c_sync, f"{len(calendar_data.get('people') or [])} people synced")

    # 3. Yahoo Finance Markets (no API key)
    s_sync = stocks_data.get("synced_at_utc")
    s_count = len(stocks_data.get("pinned") or []) + len(stocks_data.get("watchlist") or [])
    if not s_sync or s_count == 0:
        _add("stocks", "warn", None, s_sync, "No stock quotes loaded yet")
    else:
        _add("stocks", "ok", None, s_sync, f"{s_count} tickers ({stocks_data.get('market_state') or 'Unknown'})")

    # 4. Commute Routing (TomTom / Google / OSRM fallback)
    tt_cfg = bool(settings.tomtom_api_key.strip())
    gm_cfg = bool(settings.google_maps_api_key.strip())
    cm_sync = commute_data.get("synced_at_utc")
    cm_err = commute_data.get("last_api_error")
    if not commute_data.get("configured"):
        _add("commute", "unconfigured", tt_cfg or gm_cfg, cm_sync, "Configure config/commute.yaml")
    elif cm_err:
        is_auth = _is_auth_text(str(cm_err))
        _add("commute", "error" if is_auth else "warn", tt_cfg or gm_cfg, cm_sync, str(cm_err))
    elif not cm_sync:
        _add("commute", "warn", tt_cfg or gm_cfg, None, "No commute sync yet")
    else:
        prov = commute_data.get("provider") or "OSRM"
        _add("commute", "ok", tt_cfg or gm_cfg, cm_sync, f"{prov} ({len(commute_data.get('routes') or [])} routes)")

    # 5. Winix Smart Purifiers (cloud API)
    wx_cfg = bool(winix_data.get("configured"))
    wx_sync = winix_data.get("synced_at_utc")
    wx_err = winix_data.get("error")
    if not wx_cfg:
        _add("winix", "unconfigured", False, wx_sync, "WINIX_* not set in .env")
    elif wx_err:
        _add("winix", "error" if _is_auth_text(str(wx_err)) else "warn", True, wx_sync, str(wx_err))
    else:
        _add("winix", "ok", True, wx_sync, f"{len(winix_data.get('devices') or [])} device(s) online")

    # 6. Dyson HP04 (local LAN MQTT — no cloud key expiry)
    dy_cfg = bool(dyson_data.get("configured"))
    dy_sync = dyson_data.get("synced_at_utc")
    dy_err = dyson_data.get("error")
    if not dy_cfg:
        _add("dyson", "unconfigured", False, dy_sync, "DYSON_* not set in .env")
    elif dy_err:
        _add("dyson", "error" if _is_auth_text(str(dy_err)) else "warn", True, dy_sync, str(dy_err))
    else:
        _add("dyson", "ok", True, dy_sync, f"{len(dyson_data.get('devices') or [])} device(s) online (local LAN)")

    # 7. Shark robot vacuum (local LAN MQTT, no login)
    sh_sync = shark_data.get("synced_at_utc")
    if not shark_data.get("configured"):
        _add("shark", "unconfigured", None, sh_sync, "SHARK_HOST not set in .env")
    elif shark_data.get("error"):
        _add("shark", "warn", None, sh_sync, str(shark_data["error"]))
    else:
        _add("shark", "ok", None, sh_sync, "Vacuum online (local LAN)" if sh_sync else "Waiting for the first reading")

    # 8. Lennox thermostat (Lennox cloud, account login)
    lx_sync = lennox_data.get("synced_at_utc")
    if not lennox_data.get("configured"):
        _add("lennox", "unconfigured", False, lx_sync, "Not signed in (python -m app.lennox_login)")
    elif lennox_data.get("error"):
        _add("lennox", "error" if lennox_data.get("login_rejected") else "warn", True, lx_sync, str(lennox_data["error"]))
    else:
        _add("lennox", "ok", True, lx_sync, "Thermostat online" if lx_sync else "Waiting for the first reading")

    # 9. Wyze Smart Plug (API key expires 365 days from generation)
    wz_cfg = bool(wyze_data.get("configured"))
    wz_sync = wyze_data.get("state_checked_utc") or wyze_data.get("last_action_utc")
    wz_err = wyze_data.get("error")
    wz_key_status = wyze_data.get("key_status")
    wz_exp = wyze_data.get("key_expires_on")
    wz_days = wyze_data.get("key_days_remaining")
    if not wz_cfg:
        _add("wyze", "unconfigured", False, wz_sync, "WYZE_* not set in .env")
    elif wyze_data.get("auth_expired") or wz_key_status == "expired":
        _add("wyze", "error", True, wz_sync, wz_err or "Wyze API key expired", wz_exp, wz_days)
    elif wz_key_status == "expiring_soon":
        _add("wyze", "warn", True, wz_sync, f"Wyze API key expires in {wz_days} day(s)", wz_exp, wz_days)
    elif wz_err:
        _add("wyze", "warn", True, wz_sync, str(wz_err), wz_exp, wz_days)
    else:
        detail = f"Key valid ({wz_days}d left)" if wz_days is not None else "Configured (set WYZE_KEY_CREATED_DATE to track 1y expiry)"
        _add("wyze", "ok", True, wz_sync, detail, wz_exp, wz_days)

    summary = {
        "total": len(checks),
        "ok": sum(1 for c in checks if c["status"] == "ok"),
        "warning": sum(1 for c in checks if c["status"] == "warn"),
        "error": sum(1 for c in checks if c["status"] == "error"),
        "unconfigured": sum(1 for c in checks if c["status"] == "unconfigured"),
    }
    overall = "error" if summary["error"] > 0 else "warn" if summary["warning"] > 0 else "ok"
    return {
        "checked_at_utc": now.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "overall_status": overall,
        "summary": summary,
        "services": checks,
    }
