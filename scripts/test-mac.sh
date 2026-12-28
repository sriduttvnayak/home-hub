#!/usr/bin/env bash
# Run the tests on this Mac without Docker, one process per file, printing only failures and a one-line total.
# Usage: ./scripts/test-mac.sh [test_file ...]      e.g. ./scripts/test-mac.sh test_routine test_todos
set -uo pipefail
cd "$(dirname "$0")/.."
PY=.venv/bin/python

if ! $PY -c "import fastapi, caldav, wyze_sdk, winix" 2>/dev/null; then
  echo "First run: installing the hub's packages into .venv ..."
  python3 -m venv .venv && $PY -m pip install -q --disable-pip-version-check --upgrade pip \
    && $PY -m pip install -q -r hub/requirements.txt || { echo "Install failed"; exit 1; }
fi

if [ $# -gt 0 ]; then names=("$@"); else names=(tests/test_*.py); fi
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export PYTHONDONTWRITEBYTECODE=1 MQTT_ENABLED=false PYTHONPATH="$PWD/hub:$PWD/tests"
for i in "${!names[@]}"; do
  name=$(basename "${names[$i]}" .py)
  names[$i]=$name
  mkdir "$tmp/$name"
  ( DB_PATH="$tmp/$name/hub.db" CACHE_DIR="$tmp/$name/cache" BACKUP_DIR="$tmp/$name/backups" \
      perl -e 'alarm 60; exec @ARGV' $PY scripts/run-test-file.py "$name" > "$tmp/$name.log" 2>&1
    echo $? > "$tmp/$name.exit" ) &
done
wait

failed=0 total=0
for name in "${names[@]}"; do
  ran=$(sed -n 's/^Ran \([0-9]*\) test.*/\1/p' "$tmp/$name.log")
  total=$((total + ${ran:-0}))
  if [ "$(cat "$tmp/$name.exit")" != 0 ] || [ -z "$ran" ] || [ "$ran" = 0 ]; then
    failed=$((failed + 1))
    echo "--- $name FAILED"
    tail -40 "$tmp/$name.log"
  fi
done
skipped=$(sed -n 's/.*skipped=\([0-9]*\).*/\1/p' "$tmp"/*.log | awk '{s+=$1} END {print s+0}')
echo "$total tests in ${#names[@]} files: $failed files failed, $skipped tests skipped"
[ "$failed" = 0 ]
