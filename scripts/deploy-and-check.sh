#!/usr/bin/env bash
# Test here, deploy, then test and check the hub on the Pi. Prints a short summary; the full log is only shown if a step fails.
# Usage: ./scripts/deploy-and-check.sh <user>@<pi-host>      (read only apart from the deploy: never switches the plug)
set -uo pipefail
[ $# -eq 1 ] || { echo "Usage: $0 <user>@<pi-host>"; exit 1; }
cd "$(dirname "$0")/.."
PI="$1"
log=$(mktemp)
trap 'rm -f "$log" "$log".*' EXIT

echo "Mac: $(./scripts/test-mac.sh 2>&1 | tee "$log" | tail -1)"
grep -q ": 0 files failed" "$log" || { tail -60 "$log"; echo "Not deployed."; exit 1; }

./scripts/deploy-to-pi.sh "$PI" > "$log" 2>&1 || { tail -40 "$log"; echo "Deploy failed."; exit 1; }
echo "Deployed."

ssh -4 "$PI" 'cd ~/home-robotics-hub && docker run --rm --network none -v "$PWD:/repo:ro" -v /dev/null:/repo/.env:ro -w /repo \
  -e PYTHONPATH=/repo/hub -e PYTHONDONTWRITEBYTECODE=1 -e MQTT_ENABLED=false home-robotics-hub-hub python scripts/run-tests.py --all' > "$log.tests" 2>&1 &
tests=$!
ssh -4 "$PI" 'for i in $(seq 30); do curl -sf localhost:8080/api/health >/dev/null && break; sleep 1; done; sleep 3
  echo "Hub: $(curl -s localhost:8080/api/integrations/health | grep -o "\"overall_status\":\"[a-z]*\"")"
  echo "Plug (read only): $(curl -s localhost:8080/api/plug/status | grep -oE "\"(is_on|is_online)\":[a-z]*" | tr "\n" " ")"
  echo "Log: $(docker logs hub-display 2>&1 | grep -ciE "error|traceback") errors, $(docker logs hub-display 2>&1 | grep -c "requesting POST.*user/login") Wyze logins (expect 0 and 0)"' > "$log.hub" 2>&1
hub=$?
wait $tests; code=$?
echo "Pi tests: $(grep -E '^(OK|FAILED)' "$log.tests") $(grep '^Ran' "$log.tests")"
cat "$log.hub"
[ $code = 0 ] || tail -40 "$log.tests"
[ $code = 0 ] && [ $hub = 0 ] && grep -q '"overall_status":"ok"' "$log.hub"
