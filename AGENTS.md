# AGENTS.md — Home Hub Repo Guide

Lightweight index for coding agents. Read only the colocated doc for the slice you are editing.

## Repo Map

- `hub/app/` — FastAPI backend, MQTT worker, SQLite WAL DB, and integration services → see [`hub/app/README.md`](hub/app/README.md)
- `hub/app/static/` — Zero-CDN iPad Pro PWA (native ES modules + split CSS) → see [`hub/app/static/README.md`](hub/app/static/README.md)
- `config/*.example.yaml` — Public config templates (live `*.yaml` and `config/logos/` are gitignored)
- `scripts/` — `deploy-to-pi.sh`, `pi-harden.sh`, `check-winix.sh`, `dyson-otp-setup.sh`, `sim-pond.sh`
- `tests/test_regression.py` — Unit and static-asset regression suite

## Commands

- **Deploy to Pi 5:** `./scripts/deploy-to-pi.sh svnayak@piger.local`
- **Run randomized tests (fast check on every edit/deploy):**
  `docker run --rm -v "$PWD:/repo:ro" -w /repo -e PYTHONPATH=/repo/hub home-robotics-hub-hub python scripts/run-tests.py --sample 30`
- **Run full shuffled suite:**
  `docker run --rm -v "$PWD:/repo:ro" -w /repo -e PYTHONPATH=/repo/hub home-robotics-hub-hub python scripts/run-tests.py --all -v`
- **Quick syntax check:**
  `python3 -m py_compile hub/app/*.py tests/test_regression.py`

## Rules & Invariants

- **Privacy:** Never commit `.env`, `data/`, `config/calendars.yaml`, `config/commute.yaml`, `config/stocks.yaml`, or `config/logos/`.
- **Zero CDN / Zero build step:** Keep frontend as native ES modules + plain CSS served directly by FastAPI.
- **iPad power budget:** No infinite CSS animations, no auto-playing Windy iframe (`play=1`), unload Windy when hidden, minute-aligned clock tick.
- **API budget:** Cloud loops pause during Night Mode (10 PM–6 AM) or with zero WebSocket clients. Commute uses on-demand refresh (15m TTL), 7d OSRM cache, and per-route `live_traffic_schedule` (manual refresh forces live with 60s cooldown).
- **Logging:** Keep `httpx` logger at `WARNING`+ so private `.ics` URLs never leak in logs.
- **Deploy vs Push:** Deploy to `piger.local` after edits; batch `git push` to 1–3×/day max.
