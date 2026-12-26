#!/usr/bin/env bash
# One-time MyDyson Email OTP helper to fetch your Dyson HP04 local MQTT credentials.
# Runs in an ephemeral Docker container (no permanent extra packages on the Pi).
# Usage on Pi: ./scripts/dyson-otp-setup.sh
set -euo pipefail

docker run --rm -it python:3.12-slim bash -lc '
pip install -q --root-user-action=ignore --disable-pip-version-check libdyson-rest
cat > /tmp/dyson_otp.py << "PYEOF"
import asyncio
from libdyson_rest import AsyncDysonClient

async def main() -> None:
    email = input("MyDyson account email: ").strip()
    country = (input("Country code [US]: ").strip() or "US").upper()
    async with AsyncDysonClient(email=email, country=country) as client:
        challenge = await client.begin_login()
        print("\nVerification code sent to", email)
        otp = input("Enter the 6-digit OTP code from your email: ").strip()
        await client.complete_login(challenge_id=str(challenge.challenge_id), otp_code=otp)
        devices = await client.get_devices()
        if not devices:
            print("No Dyson devices found on this account.")
            return
        print("\n=== Found Dyson Devices ===")
        for d in devices:
            name = getattr(d, "name", "Dyson HP04") or "Dyson HP04"
            serial = getattr(d, "serial", "") or ""
            ptype = getattr(d, "product_type", "527") or "527"
            cred = getattr(d, "local_credentials", None)
            if not cred and serial:
                try:
                    iot = await client.get_iot_credentials(serial)
                    cred = getattr(iot, "local_credentials", None)
                except Exception as exc:
                    print(f"Warning: could not fetch IoT creds for {serial}: {exc}")
            cred_str = cred or ""
            print(f"\n# {name}")
            print(f"DYSON_NAME=\"{name}\"")
            print(f"DYSON_SERIAL=\"{serial}\"")
            print(f"DYSON_PRODUCT_TYPE=\"{ptype}\"")
            print(f"DYSON_CREDENTIAL=\"{cred_str}\"")
            print("DYSON_HOST=\"<PUT_HP04_LOCAL_IP_HERE>\"")

asyncio.run(main())
PYEOF
python3 /tmp/dyson_otp.py
'
