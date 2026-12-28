#!/usr/bin/env bash
# One-time MyDyson login: saves your Dyson's local MQTT details to .env (the credential is never shown).
# Runs in a throwaway Docker container (no permanent extra packages on the Pi).
# Usage on the Pi: ./scripts/dyson-otp-setup.sh      then set DYSON_HOST in .env and run: docker compose up -d hub
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f .env ] || { echo "No .env here. Deploy the hub first."; exit 1; }

docker run --rm -it -v "$PWD/.env:/hub.env" python:3.12-slim bash -c '
echo "Preparing (about a minute)..."
pip install -q --root-user-action=ignore --disable-pip-version-check libdyson-rest==0.18.0
cat > /tmp/dyson_otp.py << "PYEOF"
import asyncio
import logging
import os
import sys
from getpass import getpass
from pathlib import Path

from libdyson_rest import AsyncDysonClient

ENV_FILE = Path(os.environ.get("HUB_ENV_FILE", "/hub.env"))
logging.disable(logging.CRITICAL)  # the library can log secrets when something fails


def save_env(values: dict) -> None:
    """Replace the given keys in .env, keep every other line, and write in place (keeps owner and mode)."""
    lines = [
        line for line in ENV_FILE.read_text(encoding="utf-8").splitlines()
        if line.split("=", 1)[0].strip() not in values
    ]
    lines += [f"{key}=\"{value}\"" for key, value in values.items()]
    ENV_FILE.write_text("\n".join(lines) + "\n", encoding="utf-8")


def pick(devices: list):
    if len(devices) == 1:
        return devices[0]
    for i, d in enumerate(devices, 1):
        print(f"  {i}. {d.name} (type {d.type})")
    while True:
        choice = input("Which one? Number: ").strip()
        if choice.isdigit() and 1 <= int(choice) <= len(devices):
            return devices[int(choice) - 1]


async def main() -> None:
    email = input("MyDyson account email: ").strip()
    country = (input("Country code [US]: ").strip() or "US").upper()
    password = getpass("MyDyson password (nothing shows as you type): ")
    async with AsyncDysonClient(email=email, password=password, country=country) as client:
        await client.provision()  # Dyson ignores other calls until this one is made
        challenge = await client.begin_login()
        print("\nDyson has emailed you a code.")
        otp = input("Code from the email: ").strip()
        await client.complete_login(challenge_id=str(challenge.challenge_id), otp_code=otp)
        devices = await client.get_devices()
        usable = [d for d in devices if d.connected_configuration and d.connected_configuration.mqtt]
        if not usable:
            names = ", ".join(d.name for d in devices) or "none"
            sys.exit(f"No Wi-Fi Dyson on this account (devices found: {names}). Nothing was saved.")
        device = pick(usable)
        mqtt = device.connected_configuration.mqtt
        credential = client.decrypt_local_credentials(mqtt.local_broker_credentials, device.serial_number)

    product_type = mqtt.mqtt_root_topic_level or device.type
    save_env({
        "DYSON_NAME": "".join(c for c in device.name if c not in "\"\\$\r\n"),
        "DYSON_SERIAL": device.serial_number,
        "DYSON_CREDENTIAL": credential,
        "DYSON_PRODUCT_TYPE": product_type,
    })
    print(f"\nSaved to .env: {device.name}, type {product_type}. The credential was saved but not shown.")


try:
    asyncio.run(main())
except (KeyboardInterrupt, EOFError):
    sys.exit("\nStopped. Nothing was saved.")
except Exception as exc:
    sys.exit(f"\nLogin failed: {exc}\nNothing was saved.")
PYEOF
python3 /tmp/dyson_otp.py
'
