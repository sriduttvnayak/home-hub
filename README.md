# Home Hub — Raspberry Pi 5 Display & Telemetry Control Plane

[![CI](https://github.com/sriduttvnayak/home-hub/actions/workflows/ci.yml/badge.svg)](https://github.com/sriduttvnayak/home-hub/actions/workflows/ci.yml)

Always-on **Raspberry Pi 5 (8GB)** edge hub serving a three-tab kiosk dashboard (**Family · Around · Ops-Center**) to a repurposed **USB-C iPad Pro**, with local MQTT + SQLite (WAL) sensor telemetry.

- **Agent / Contributor Guide:** [`AGENTS.md`](AGENTS.md)
- **Backend Architecture & Contracts:** [`hub/app/README.md`](hub/app/README.md)
- **Frontend ES Modules & Power Rules:** [`hub/app/static/README.md`](hub/app/static/README.md)

## Screenshots *(Demo Data)*

| Family — 3-Day Glance View | Family — Today & Live Markets |
|---|---|
| ![Family 3-Day View](docs/screenshots/01-family-3day.png) | ![Family Today & Markets](docs/screenshots/02-family-today-markets.png) |

| Around — Wind Map, AQI, Commute & Starry-Sky Charts | Ops-Center — MQTT Pond Telemetry & Air Purifiers |
|---|---|
| ![Around Tab](docs/screenshots/03-around-weather-commute.png) | ![Ops-Center Tab](docs/screenshots/04-robops-telemetry.png) |

![Hourly Temp/UV Starry-Sky Chart](docs/screenshots/05-temp-uv-sky-zoom.png)

![Get Around Drive Times](docs/screenshots/06-get-around-commute-zoom.png)

## Highlights

- **Decoupled HMI + Edge Compute:** Docker Compose (`eclipse-mosquitto` + `fastapi`) on Pi 5; zero-CDN, zero-build ES-module PWA on iPad Pro with auto-reload on deploy (`boot_id` + `Cache-Control: no-store`).
- **Minimalist Design & Power Savings:** Borderless nested tiles, micro-dot chart legend (`• Temp • UV • Wind`), flatter weather bars, thinner trimmed UV curve (hidden when peak UV `< 1`), de-duplicated High/Low labels, static `OFF`/`SLP`/`LO`/`ME`/`HI`/`MAX` fan badges, zero infinite CSS animations, on-demand Windy `▶ Play` (unloaded when hidden), and minute-aligned clock.
- **API & Key Hygiene:** Night Mode (10 PM–6 AM) + idle cloud-poll pause, scheduled TomTom live traffic (US federal holidays, `exclude_days`, 7d OSRM cache, 15m tab TTL, 60s manual cooldown), **`GET /api/integrations/health`** (secret-free status for all 7 integrations), and **Wyze 1-year key expiry tracking** (`WYZE_KEY_CREATED_DATE`).
- **Security & Privacy by Default:** Security headers (`nosniff`, `no-referrer`, `SAMEORIGIN`), strict input/mode allowlists, HTML escaping, MQTT non-object JSON rejection, parameterized SQLite queries, and gitignored local configs (`.env`, `config/*.yaml`, `config/logos/`).

## Quick Start (Raspberry Pi 5)

1. **Harden Pi 5 & install Docker** (first time only):
   ```bash
   ssh <user>@<pi-host> 'bash -s' < scripts/pi-harden.sh
   ```
2. **Deploy from laptop:**
   ```bash
   ./scripts/deploy-to-pi.sh <user>@<pi-host>
   ```
3. **Configure private files on the Pi** (preserved across deploys):
   ```bash
   cd ~/home-robotics-hub
   cp .env.example .env && chmod 600 .env
   cp config/calendars.example.yaml config/calendars.yaml && chmod 600 config/calendars.yaml
   cp config/commute.example.yaml config/commute.yaml && chmod 600 config/commute.yaml
   cp config/stocks.example.yaml config/stocks.yaml && chmod 600 config/stocks.yaml
   docker compose up -d hub
   ```
4. **Run tests (125 tests — unit, regression, security, E2E, reliability, a11y, compatibility):**
   ```bash
   # On a Mac without Docker (first run installs the packages into .venv)
   ./scripts/test-mac.sh

   # Fast randomized check (defaults to 30/125 tests)
   docker run --rm -v "$PWD:/repo:ro" -w /repo -e PYTHONPATH=/repo/hub home-robotics-hub-hub \
     python scripts/run-tests.py

   # Full shuffled suite (CI runs all 125 on every push/PR)
   docker run --rm -v "$PWD:/repo:ro" -w /repo -e PYTHONPATH=/repo/hub home-robotics-hub-hub \
     python scripts/run-tests.py --all -v
   ```

## iPad Pro Kiosk Setup (Guided Access + 40%–70% Smart Plug)

1. Open `http://<pi-ip>:8080` in Safari → Share → **Add to Home Screen** → launch full-screen.
2. Disable Bluetooth, Location, Siri, iCloud Photos, and Background App Refresh; enable **Limit Frame Rate (60 Hz)**; set daytime brightness to **45–55%**.
3. Enable **Guided Access** (*Settings → Accessibility → Guided Access*).
4. Add Apple Shortcuts automations:
   - **10:00 PM:** Set Brightness `0%` + Low Power Mode `On` (optional: `Lock Screen` for ~0.2 W true sleep if you don't need hands-off 6 AM wake).
   - **6:00 AM:** Set Brightness `50%` + Low Power Mode `Off`.
   - **Battery > 70% / < 40%:** Toggle smart plug Off / On to protect battery health during 24/7 operation. After **Get Contents of URL**, add **Get Dictionary Value** for `result`, then **If** it is not `ok`, **Show Notification** with the `message` value.

## Family To-Dos

The **Today** view has a to-do square for each name in `TODO_OWNERS` (`.env`). Tap to add or check off; finished items drop to the bottom and clear at midnight.

- **Phones:** open `http://<pi-address>:8080/todo` on the home Wi-Fi and use **Share → Add to Home Screen**.
- **Siri:** make a Shortcut with **Ask for Input** (Text), then **Get Contents of URL** `http://<pi-address>:8080/api/todos`, method `POST`, JSON body `owner` (a name from `TODO_OWNERS`) and `title` (the input). **Get Dictionary Value** `message` gives a reply to show or speak.
- **Storybook theme:** `TODO_PRINCESS_OWNER` gives that person's square one of eight original princess themes, changing every hour. To use your own picture, save it on the Pi as `config/logos/princess-<id>.png` (gitignored).

  | id | Theme |
  |---|---|
  | `ice` | Snow Queen |
  | `ocean` | Sea Princess |
  | `rose` | Rose Princess |
  | `slipper` | Glass Slipper Princess |
  | `lantern` | Lantern Princess |
  | `apple` | Apple Princess |
  | `lamp` | Desert Princess |
  | `mountain` | Mountain Princess |

- **Sidebar:** **Home** is the family view and **Tasks** shows the to-do quadrant full size. On the personal page it lists that person's views instead: **Routines**, **Tasks** (only their to-dos) and **Calendar** (the next five days of `Family` events, plus any event or calendar that names them).
- **Personal page:** the same person gets their own tab under the main tabs, shown only on the **Family** tab, with a chart of picture steps in animated 3D: Morning from midnight until 2 PM, then Bedtime (`BEDTIME_FROM_HOUR` in `hub/app/routine_service.py`). A button at the top opens the other one until you leave the page or the time of day switches it. Tapping a step plays its animation and gives it a check mark and colors in a flower petal. A finished step can't be tapped again for 15 minutes (`LOCK_S` in `hub/app/routine_service.py`), so it doesn't become a toy; after that a tap undoes it. To undo a mistaken tap sooner, hold the card for 3 seconds, then tap **Undo**. Set `ROUTINE_PARENT_PIN` (4 digits) in `.env` to ask for a parent PIN there instead; five wrong tries pause it for 5 minutes. The hub checks the PIN and never sends it to the page, but like everything here it travels over your Wi-Fi unencrypted, so don't reuse an important PIN; the chart starts fresh at midnight. Change the steps in `hub/app/routine_service.py`.
- The hub has no login, so anyone on your Wi-Fi can see and change to-dos.
