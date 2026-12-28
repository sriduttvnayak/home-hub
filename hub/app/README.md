# Home Hub — Backend Services (`hub/app/`)

Public contracts and non-obvious gotchas for the FastAPI + MQTT backend.

## Module Map

| File | Responsibility |
|---|---|
| `main.py` | FastAPI routes, WebSocket `ConnectionManager`, cloud-poll gating, startup lifespan |
| `config.py` | Pydantic `Settings` loaded from `.env` |
| `pi_metrics.py` | Zero-dep Pi 5 `/proc` + `/sys` host metrics (temp, load, RAM, disk, fan RPM, Wi-Fi, undervoltage) |
| `api_health.py` | Secret-free health & key-expiry aggregator exposed at `GET /api/integrations/health` |
| `safe_errors.py` | Strips URLs from upstream errors; use `safe_error(exc)` for anything logged or returned by the API |
| `db.py` | SQLite (WAL mode) telemetry & health store + nightly gzipped backup |
| `mqtt_worker.py` | Eclipse Mosquitto subscriber for `pond/telemetry` and `pond/health` |
| `sim_publisher.py` | Deterministic `SIM` payloads for testing without hardware |
| `calendar_service.py` | Multi-person Google/iCloud `.ics` + CalDAV aggregator with cross-calendar deduplication |
| `weather_service.py` | Open-Meteo primary + optional secondary city, AQI, sunrise/sunset, hourly Temp/UV/Wind/weather code |
| `commute_service.py` | TomTom → Google → OSRM routing with per-route `live_traffic_schedule`, US federal holidays, `exclude_days`, 7d OSRM cache, 15m tab TTL, 60s manual cooldown |
| `stocks_service.py` | Market quotes with US market-hours/holiday/early-close state machine |
| `winix_service.py` | Winix Smart Wi-Fi purifiers (filter hours → %, air quality, fan speed, PlasmaWave) |
| `dyson_service.py` | Dyson Pure Hot+Cool (HP04) over local LAN MQTT (no cloud polling) |
| `wyze_service.py` | Wyze Smart Plug toggle for iPad Pro 40%–70% battery cycling |

## Gotchas

- **Night Mode / Idle gating (`main.py`):** `_should_poll_cloud()` skips Calendar, Weather, Winix, and Stocks polling during 10 PM–6 AM local time or when `ws_manager.has_clients()` is `False` (once cached data exists; demo events don't count). A skipped poll is rechecked every 30s, so data refreshes soon after a dashboard connects or Night Mode ends.
- **Plug state (`_plug_loop`):** rechecked every 5 min under the same gating (read-only, never switches the plug); stops after an auth failure until a manual refresh or plug action succeeds.
- **Plug switching (`POST /api/plug/on|off`):** returns `result` (`ok`/`failed`) and `message`; failures also use HTTP 502 (Wyze) or 503 (not configured). Shortcuts must check `result`, because they ignore the HTTP status.
- **Commute refresh (`POST /api/commute/refresh`):** `?source=tab` respects TTL and per-route schedules; `?source=manual` passes `force_live=True` with a 60s debounce.
- **SIM vs real pond data:** SIM rows are hidden from state and charts while real hardware has reported in the last 7 days (`include_sim=true` on `/api/pond/history` still returns them).
- **Canonical MQTT topics:**
  - `pond/telemetry` (QoS 1, retained): `ts_utc`, `device_id`, `sim_mode`, `metrics.{ph,tds_ppm,turbidity_ntu,water_temp_c}`, `alert_state`, `sensor_fault_flags`
  - `pond/health` (QoS 1, retained, LWT `status: "offline"`): `ts_utc`, `device_id`, `status`, `uptime_s`, `rssi_dbm`, `reset_reason`, `crash_count`
- **Secret hygiene:** `httpx` logger is clamped to `WARNING`+ so private `.ics` feed URLs and API keys never appear in logs.
