# Home Hub — Backend Services (`hub/app/`)

Public contracts and non-obvious gotchas for the FastAPI + MQTT backend.

## Module Map

| File | Responsibility |
|---|---|
| `main.py` | FastAPI routes, WebSocket `ConnectionManager`, cloud-poll gating, startup lifespan |
| `config.py` | Pydantic `Settings` loaded from `.env` |
| `pi_metrics.py` | Zero-dep Pi 5 `/proc` + `/sys` host metrics (temp, load, RAM, disk, fan RPM, Wi-Fi, undervoltage) |
| `api_health.py` | Secret-free health & key-expiry aggregator exposed at `GET /api/integrations/health` |
| `safe_errors.py` | Strips URLs, Bearer tokens, and secret key/value pairs from errors; use `safe_error(exc)` for anything logged or returned by the API |
| `yaml_cache.py` | Shared mtime-cached `load_yaml_cached()` (avoids repeated disk reads/YAML parses) and atomic `0o600` `write_private_json()` |
| `private_keys.py` | Reads the Lennox certificate and Winix key from `private_keys/` (gitignored; the deploy copies it to the Pi) |
| `db.py` | SQLite (WAL mode) telemetry & health store + nightly gzipped backup |
| `mqtt_worker.py` | Eclipse Mosquitto subscriber for `pond/telemetry` and `pond/health` |
| `sim_publisher.py` | Deterministic `SIM` payloads for testing without hardware |
| `calendar_service.py` | Multi-person Google/iCloud `.ics` + CalDAV aggregator with cross-calendar deduplication |
| `event_weather.py` | Destination weather during calendar events 3+ miles from home (a temperature range only if it varies by more than 5°F; rain above 20% and UV above 3 within an hour of the event); sends only the city, never the street address or title |
| `leave_times.py` | "Leave by" times on calendar events with a street address (or named like a `commute.yaml` destination): TomTom address lookup + drive from home arriving at the start time, rounded down to 5 min. Sends only the street address, never the title. Needs `commute.yaml` and `TOMTOM_API_KEY` |
| `weather_service.py` | Open-Meteo primary + optional secondary city, AQI, sunrise/sunset, hourly Temp/UV/Wind/weather code |
| `commute_service.py` | TomTom → Google → OSRM routing with per-route `live_traffic_schedule`, US federal holidays, `exclude_days`, 7d OSRM cache, 15m tab TTL, 60s manual cooldown |
| `stocks_service.py` | Market quotes with US market-hours/holiday/early-close state machine |
| `winix_service.py` | Winix Smart Wi-Fi purifiers (filter hours → %, air quality, fan speed, PlasmaWave) |
| `dyson_service.py` | Dyson Hot+Cool (HP04, HP07) over local LAN MQTT (no cloud polling); finds it again by MAC if its IP changes |
| `shark_service.py` | Shark robot vacuum battery and status over local LAN MQTT (read only, no login; `SHARK_HOST`) |
| `lennox_service.py` | Lennox iComfort thermostat through Lennox's cloud (read only, unofficial); sign in with `lennox_login.py`, login kept in the hub's data folder |
| `lan_device.py` | Finds the Dyson and Shark again by MAC when the router changes their address |
| `devices_service.py` | Everything on the home Wi-Fi by MAC (`LAN_ROUTER`), with your names and the rooms of the 3D house from `config/house.yaml`, with internet/router uptime, Google speaker names and Wyze on/off; no new logins |
| `routine_service.py` | Morning and bedtime picture steps and which are done today (`GET /api/routine`, `PATCH /api/routine/{step} {done}`) |
| `pickup_service.py` | Trash pickup cards: the schedule in `config/pickup.yaml` (gitignored; no file, no cards) and which were checked off, by date (`GET /api/pickup`, `PATCH /api/pickup/{day} {done}`); drawn by `static/js/pickup.js` |
| `todo_service.py` | Family to-dos in `hub.db` (owners from `TODO_OWNERS`); shown on the Today and Tasks views and the phone page `/todo` |
| `wyze_service.py` | Wyze Smart Plug toggle for iPad Pro 40%–70% battery cycling |

## Gotchas

- **Night Mode / Idle gating (`main.py`):** `_should_poll_cloud()` skips Calendar, Weather, Stocks and every device refresh (Winix, Dyson, Shark, Lennox, Wyze, the device list) during 10 PM–6 AM local time or when `ws_manager.has_clients()` is `False`: no dashboard is open, or each one shows the black screen (the page sends `screen:off` / `screen:on`). Devices are read once after a start; the rest until cached data exists (demo events don't count). A skipped poll is rechecked every 30s, so data refreshes soon after a dashboard connects or Night Mode ends.
- **Stocks (`needs_refresh`):** fetched every 5 min from 9:30 AM to 4:20 PM ET on trading days, then left alone until the next session. The label also covers Pre-Market, After Hours and Overnight (9 PM–4 AM ET), but Yahoo's feed has no overnight prices. Incomplete syncs retry every 30 min; editing `stocks.yaml` triggers a refetch.
- **Winix:** the device list (a six-call sign-in) is kept in memory for 24h; polls only read each purifier's status. A silent purifier shortens that to 1h, and `POST /api/winix/refresh` re-lists immediately.
- **Refresh intervals:** `*_REFRESH_SECONDS` in the Pi's `.env` override the defaults in `config.py`, and deploys never change `.env`.
- **Plug state (`_plug_loop`):** rechecked every 5 min under the same gating (read-only, never switches the plug); stops after an auth failure until a manual refresh or plug action succeeds.
- **Wyze session:** saved to `CACHE_DIR/wyze_session.json` (mode 600) and reused across restarts, because Wyze rate-limits logins. The hub logs in again only if the credentials change or Wyze rejects the session.
- **Plug switching (`POST /api/plug/on|off`):** returns `result` (`ok`/`failed`) and `message`; failures also use HTTP 502 (Wyze) or 503 (not configured). Shortcuts must check `result`, because they ignore the HTTP status.
- **To-dos (`/api/todos`):** `POST {owner, title}`, `PATCH /{id} {done}`, `DELETE /{id}`; replies carry `result` and `message`. Finished items show until local midnight and stay in the database.
- **Commute refresh (`POST /api/commute/refresh`):** `?source=tab` respects TTL and per-route schedules; `?source=manual` passes `force_live=True` with a 60s debounce.
- **Leave-by checks (`leave_times.py`):** run inside the calendar refresh, so only while a dashboard is showing. Each event in the next 5 days is checked once a day, then once an hour on its own day until it is time to leave. Failed checks and manual calendar refreshes follow the same limits; addresses are looked up once and cached. Without traffic data it falls back to OSRM and the card says "without traffic".
- **SIM vs real pond data:** SIM rows are hidden from state and charts while real hardware has reported in the last 7 days (`include_sim=true` on `/api/pond/history` still returns them).
- **Canonical MQTT topics:**
  - `pond/telemetry` (QoS 1, retained): `ts_utc`, `device_id`, `sim_mode`, `metrics.{ph,tds_ppm,turbidity_ntu,water_temp_c}`, `alert_state`, `sensor_fault_flags`
  - `pond/health` (QoS 1, retained, LWT `status: "offline"`): `ts_utc`, `device_id`, `status`, `uptime_s`, `rssi_dbm`, `reset_reason`, `crash_count`
- **Secret hygiene:** `httpx` logger is clamped to `WARNING`+ so private `.ics` feed URLs and API keys never appear in logs.
