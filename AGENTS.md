# AGENTS.md — Home Hub Repo Guide

Lightweight index for coding agents. Read only the colocated doc for the slice you are editing.

## Repo Map

- `hub/app/` — FastAPI backend, MQTT worker, SQLite WAL DB, and integration services → see [`hub/app/README.md`](hub/app/README.md)
- `hub/app/static/` — Zero-CDN iPad Pro PWA (native ES modules + split CSS) → see [`hub/app/static/README.md`](hub/app/static/README.md)
- `config/*.example.yaml` — Public config templates (live `*.yaml` and `config/logos/` are gitignored)
- `scripts/` — test, preview and deploy commands (below), plus one-off tools: `pi-harden.sh`, `check-winix.sh`, `dyson-otp-setup.sh`, `sim-pond.sh`, `check-3d-security.py`
- `tests/` — 16 files; run only the ones for your slice while editing:

| Changing | Run |
|---|---|
| Routine chart, 3D pictures | `test_routine` |
| To-dos, storybook themes | `test_todos` |
| Page markup, app wiring, accessibility | `test_frontend_contracts test_usability_accessibility test_e2e_system` |
| Calendar, weather, event weather | `test_weather_calendar_unit test_event_weather test_freshness_regression test_regression` |
| Commute | `test_commute_unit test_freshness_regression test_reliability_failover test_regression` |
| Stocks, Winix, Dyson | `test_air_and_stocks_unit test_freshness_regression test_reliability_failover` |
| Wyze plug, keys, API health | `test_api_expiry_unit test_data_safety_regression` |
| `main.py`, database, MQTT, Pi metrics | `test_e2e_system test_pi_and_db_unit test_security_unit test_data_safety_regression` |

## Skip Unless Needed

- `hub/app/static/vendor/` — minified three.js (~750 KB). Never read or hand-edit it. To upgrade, replace the whole folder from npm, then run the check below.
- 3D routine pictures — `ROUTINE_ART.md`, `js/paper/`, `js/pictures/`, `js/routine3d.js` and `js/routine-*.js` in `hub/app/static/`. Read these only when the task changes or debugs the 3D pictures. `js/routine.js` (the chart itself) is not included.

## Commands

- **Tests on a Mac (no Docker, prints failures only):** `./scripts/test-mac.sh` for all, or `./scripts/test-mac.sh test_routine test_todos`
- **Deploy and check (tests, deploy, tests on the Pi, health; ~7 lines of output):** `./scripts/deploy-and-check.sh svnayak@piger.local`
- **Preview the page:** `.venv/bin/python scripts/preview.py` (run in the background), then `http://localhost:8765/`
- **See routine pictures:** `/pictures?ids=m-milk,b-story&at=0,0.4,0.7` on the preview; one screenshot covers looks, motion and drawing cost
- **Check three.js and the 3D files for vulnerabilities (also weekly in GitHub Actions):** `python3 scripts/check-3d-security.py`
- **Tests where Docker exists (the Pi):** see `README.md`, step 4

## Rules & Invariants

- **Privacy:** Never commit `.env`, `data/`, `config/calendars.yaml`, `config/commute.yaml`, `config/stocks.yaml`, `config/house.yaml`, `config/logos/`, or `hub/app/private_keys/`. The repo is public: `scripts/check-keys.py` blocks keys before each commit (turn it on in a new clone with `git config core.hooksPath .githooks`) and in CI.
- **Zero CDN / Zero build step:** Keep frontend as native ES modules + plain CSS served directly by FastAPI.
- **iPad power budget:** No infinite CSS animations, no auto-playing Windy iframe (`play=1`), unload Windy when hidden, minute-aligned clock tick.
- **API budget:** Cloud and device loops pause during Night Mode (10 PM–6 AM), behind the black screen, or with zero WebSocket clients. Commute uses on-demand refresh (15m TTL), 7d OSRM cache, and per-route `live_traffic_schedule` (manual refresh forces live with 60s cooldown).
- **Logging:** Keep `httpx` logger at `WARNING`+ so private `.ics` URLs never leak in logs.
- **Deploy vs Push:** Deploy to `piger.local` once per finished batch of edits, not after each one; batch `git push` to 1–3×/day max.

## Keeping AI Sessions Cheap

- Never search `hub/app/static/vendor/` (minified; one match can return 700 KB). `rg` skips it through `.ignore`; with `grep -r` add `--exclude-dir=vendor`.
- Read one slice: its README row, its module, its tests. Editing a 3D picture needs only `js/paper/<step>.js` and `js/routine-paper.js`.
- Group related changes, then test, look and deploy once.
- Start a new chat for an unrelated topic; long chats cost far more than the code does.
