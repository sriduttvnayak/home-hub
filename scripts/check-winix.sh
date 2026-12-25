#!/usr/bin/env bash
# Quick CLI check of all Winix Smart purifiers via the running Hub API
# Usage: ./scripts/check-winix.sh [hub-url]
set -euo pipefail

HUB_URL="${1:-http://localhost:8080}"
curl -sS -X POST "${HUB_URL}/api/winix/refresh" | python3 -m json.tool
