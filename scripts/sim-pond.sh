#!/usr/bin/env bash
# Inject simulated PRD-01 Pond telemetry into a running Hub instance
# Usage: ./scripts/sim-pond.sh [mode] [hub-url]
# Modes: seed24h | seed7d | ok | warn | critical | fault | safe_mode | offline | clear
set -euo pipefail

MODE="${1:-seed24h}"
HUB_URL="${2:-http://localhost:8080}"

if [ "$MODE" = "clear" ]; then
  curl -sS -X DELETE "${HUB_URL}/api/pond/sim" | python3 -m json.tool
else
  curl -sS -X POST "${HUB_URL}/api/pond/simulate" \
    -H "Content-Type: application/json" \
    -d "{\"mode\": \"${MODE}\"}" | python3 -m json.tool
fi
