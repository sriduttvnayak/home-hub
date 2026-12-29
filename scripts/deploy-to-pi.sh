#!/usr/bin/env bash
# Deploy Home Robotics Hub to Raspberry Pi 5 over SSH
# Usage: ./scripts/deploy-to-pi.sh <user>@<pi-host> [remote-dir]
set -euo pipefail

if [ $# -lt 1 ]; then
  echo "Usage: $0 <user>@<pi-host> [remote-dir]"
  echo "Example: $0 pi@pi5.local ~/home-robotics-hub"
  exit 1
fi

PI_TARGET="$1"
REMOTE_DIR="${2:-~/home-robotics-hub}"
REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"

echo "Syncing $REPO_ROOT -> $PI_TARGET:$REMOTE_DIR ..."
ssh -4 "$PI_TARGET" "mkdir -p $REMOTE_DIR/config/logos $REMOTE_DIR/data/hub $REMOTE_DIR/data/mosquitto $REMOTE_DIR/data/mosquitto-log"

# A checkout without the private keys must not delete the ones on the Pi.
KEEP_KEYS=(--exclude '.githooks/')
[ -d "$REPO_ROOT/hub/app/private_keys" ] || KEEP_KEYS+=(--exclude 'hub/app/private_keys/')

rsync -avz --delete "${KEEP_KEYS[@]}" \
  -e "ssh -4" \
  --exclude '.git/' \
  --exclude '.env' \
  --exclude 'config/calendars.yaml' \
  --exclude 'config/commute.yaml' \
  --exclude 'config/stocks.yaml' \
  --exclude 'config/house.yaml' \
  --exclude 'config/logos/' \
  --exclude 'data/' \
  --exclude '.venv/' \
  --exclude '__pycache__/' \
  --exclude '.DS_Store' \
  "$REPO_ROOT/" "$PI_TARGET:$REMOTE_DIR/"

echo "Ensuring .env exists on Pi and launching Docker Compose stack..."
ssh -4 "$PI_TARGET" "cd $REMOTE_DIR && [ -f .env ] || cp .env.example .env; docker compose up -d --build"

echo ""
echo "Deployed! Open on your iPad Pro:"
PI_IP=$(ssh -4 "$PI_TARGET" "hostname -I | awk '{print \$1}'")
echo "  http://${PI_IP}:8080"
