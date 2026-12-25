# Home Hub — Raspberry Pi 5 Display & Telemetry Control Plane

[![CI](https://github.com/sriduttvnayak/home-hub/actions/workflows/ci.yml/badge.svg)](https://github.com/sriduttvnayak/home-hub/actions/workflows/ci.yml)

An always-on **Raspberry Pi 5 (8GB)** edge hub serving a three-tab kiosk dashboard (**Family · Around · Ops-Center**) to a repurposed **USB-C iPad Pro** while ingesting local sensor telemetry over **MQTT + SQLite (WAL mode)**.

## Screenshots *(Demo Data)*

| Family — 3-Day Glance View | Family — Today & Live Markets |
|---|---|
| ![Family 3-Day View](docs/screenshots/01-family-3day.png) | ![Family Today & Markets](docs/screenshots/02-family-today-markets.png) |

| Around — Wind Map, AQI, Commute & Starry-Sky Charts | Ops-Center — MQTT Pond Telemetry & Winix Air Quality |
|---|---|
| ![Around Tab](docs/screenshots/03-around-weather-commute.png) | ![Ops-Center Tab](docs/screenshots/04-robops-telemetry.png) |

**Hourly Temp/UV & Living Sky-Phase Detail** *(daylight → golden hour → twilight → starry night with real-time moon phase & shooting stars)*:

![Hourly Temp/UV Starry-Sky Chart](docs/screenshots/05-temp-uv-sky-zoom.png)

**Get Around — Configurable 4-Destination Drive Times** *(auto-updates every 30 min, 7 AM–8 PM, with custom icons/logos in gitignored `config/commute.yaml`)*:

![Get Around Drive Times](docs/screenshots/06-get-around-commute-zoom.png)

## Architecture

- **Decoupled HMI + Edge Compute:** Headless Raspberry Pi 5 runs Docker Compose (`eclipse-mosquitto` + `fastapi` hub) on local LAN; iPad Pro loads the zero-CDN PWA in Guided Access kiosk mode with automatic reload on new deploys (`boot_id` + `Cache-Control: no-store`).
- **Family Tab:** Hub-side aggregation of **Google Calendar** and **Apple iCloud** feeds (`.ics` + CalDAV) with cross-calendar deduplication, `3 Days` / `5 Days` / `Today` views, embedded daily forecast/UV/wind, live **Markets** (US holiday & early-close guarded), **Winix C545** live air quality & filter life, and a 2-row **Pi 5 Hardware Health** header (`CPU Temp/Load, RAM, Uptime, Disk, Fan RPM, Wi-Fi %, Undervoltage`).
- **Around Tab:** Live **Windy NOAA HRRR** Clouds & Wind map, **US AQI** card, configurable **Get Around** driving-time tiles (7 AM–8 PM auto-refresh), 6-day high-contrast local forecast, and **Temp/UV + living sky-phase charts** (daylight, dawn/dusk, twilight, starry night with real-time astronomical moon phase) for your primary & optional secondary city.
- **Ops-Center Tab:** MQTT + SQLite WAL telemetry pipeline for backyard sensors with 24h/7d inline SVG charts, hardware-fault vs. water-quality separation, `SIM` test mode, and Winix purifier diagnostics.
- **Privacy by Default:** All personal credentials, locations, calendars, commute destinations, custom logos, and stock watchlists live exclusively in **gitignored** local files (`.env`, `config/calendars.yaml`, `config/commute.yaml`, `config/stocks.yaml`, `config/logos/`).

## Quick Start (Raspberry Pi 5)

1. **Harden Pi 5 & install Docker** (first time only):
   ```bash
   ssh <user>@<pi-host> 'bash -s' < scripts/pi-harden.sh
   ```
   *(Reboot once after Docker install so your user's `docker` group and headless `config.txt` tweaks take effect.)*

2. **Deploy from your laptop:**
   ```bash
   ./scripts/deploy-to-pi.sh <user>@<pi-host>
   ```

3. **Configure your private local files on the Pi** (all gitignored & preserved across deploys):
   ```bash
   ssh <user>@<pi-host>
   cd ~/home-robotics-hub
   cp .env.example .env && chmod 600 .env
   cp config/calendars.example.yaml config/calendars.yaml && chmod 600 config/calendars.yaml
   cp config/commute.example.yaml config/commute.yaml && chmod 600 config/commute.yaml
   cp config/stocks.example.yaml config/stocks.yaml && chmod 600 config/stocks.yaml
   ```
   Edit those files with your hub name, primary/secondary city coordinates, `.ics` feeds, destinations (optional PNG logos go in `config/logos/`), and stock tickers, then run `docker compose up -d hub`.

4. **Run the regression test suite:**
   ```bash
   docker run --rm -v "$PWD:/repo:ro" -w /repo -e PYTHONPATH=/repo/hub home-robotics-hub-hub \
     python -m unittest discover -s /repo/tests -v
   ```

## Canonical MQTT Schemas

- `pond/telemetry` (QoS 1, retained): `ts_utc`, `device_id`, `sim_mode`, `metrics.{ph,tds_ppm,turbidity_ntu,water_temp_c}`, `alert_state`, `sensor_fault_flags`
- `pond/health` (QoS 1, retained, LWT sets `status: "offline"`): `ts_utc`, `device_id`, `status`, `uptime_s`, `rssi_dbm`, `reset_reason`, `crash_count`

## iPad Pro Kiosk Setup (Guided Access + 20%–80% Smart Plug)

1. Open `http://<pi-ip>:8080` in Safari on the iPad Pro → Share → **Add to Home Screen** → launch full-screen.
2. Disable unused background drains (Bluetooth, Location, Siri, iCloud Photos, Background App Refresh) and set daytime brightness to **45–55%**.
3. Enable **Guided Access** (*Settings → Accessibility → Guided Access*) to lock full-screen.
4. Add two **Apple Shortcuts** automations:
   - **10:00 PM:** Set Brightness to `0%` + Turn Low Power Mode `On`.
   - **6:00 AM:** Set Brightness to `50%` + Turn Low Power Mode `Off`.
   - **Battery > 80% / < 20%:** Toggle your smart plug Off / On to protect the battery during 24/7 operation.
