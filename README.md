# Home Robotics Hub (Phase 1 — Display & Telemetry Control Plane)

An always-on **Raspberry Pi 5 (8GB)** edge hub serving a two-tab kiosk dashboard to a repurposed **USB-C iPad Pro** while ingesting backyard sensor telemetry over **MQTT + SQLite (WAL mode)**.

## Architecture (Phase 1)

- **Decoupled HMI + Edge Compute:** Headless Raspberry Pi 5 runs Docker Compose (`eclipse-mosquitto` + `fastapi` hub) on local LAN; iPad Pro loads the zero-CDN PWA in Guided Access kiosk mode.
- **Family Tab (Default):** Hub-side aggregation of multiple **Google Calendar** and **Apple iCloud** feeds (`.ics` + CalDAV) with cross-calendar event deduplication, per-person color coding, and zero-key **Open-Meteo** local weather.
- **RobOps Tab:** Live backyard Pond Sensor metrics (**pH, TDS, Turbidity, Water Temp**) with 24h/7d inline SVG trend charts, `Online / Stale / Safe Mode / Offline` health tracking, strict **hardware-fault vs. water-quality separation**, `SIM` payload badging, **Winix Smart air purifier filter life & air quality**, and reserved Phase 2/4 node tiles.
- **24/7 Kiosk Hygiene:** Automated **10 PM–6 AM** pure-black night screen (tap to peek 15s, zero morning unlock), **3:00 AM** silent Safari page reload, `"Hub Offline — Last Updated"` auto-retry banner, and nightly compressed SQLite backups.

## Quick Start (Raspberry Pi 5)

1. **Harden Pi 5 & install Docker** (first time only):
   ```bash
   ssh <user>@<pi-host> 'bash -s' < scripts/pi-harden.sh
   ```
   *(Reboot once after Docker install so your user's `docker` group and `dtoverlay=disable-bt` take effect.)*

2. **Deploy from your laptop:**
   ```bash
   ./scripts/deploy-to-pi.sh <user>@<pi-host>
   ```

3. **Configure your calendars on the Pi:**
   ```bash
   ssh <user>@<pi-host>
   cd ~/home-robotics-hub
   cp config/calendars.example.yaml config/calendars.yaml
   nano config/calendars.yaml   # paste Google secret .ics / iCloud feeds
   ```
   Click the refresh icon on the Family tab (or wait up to 7 minutes for auto-sync).

4. **Enable Winix Smart Filter Status (optional):**
   Add your Winix Smart credentials to `~/home-robotics-hub/.env` on the Pi:
   ```bash
   WINIX_USERNAME="you@example.com"
   WINIX_PASSWORD="your-password"
   ```
   Then restart the hub (`docker compose up -d hub`) — filter life % (`A21`), hours used, and live air quality refresh automatically every 15 minutes (or trigger immediately via `./scripts/check-winix.sh http://<pi-ip>:8080`).

5. **Test the RobOps telemetry pipeline immediately (SIM mode):**
   ```bash
   ./scripts/sim-pond.sh seed24h http://<pi-ip>:8080
   ./scripts/sim-pond.sh fault   http://<pi-ip>:8080
   ./scripts/sim-pond.sh clear   http://<pi-ip>:8080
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
