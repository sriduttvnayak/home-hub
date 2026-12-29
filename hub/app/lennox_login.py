"""Sign the hub in to Lennox. Run in the hub container: python -m app.lennox_login

Tries the login once and saves it only when it works, in a file only the hub can read.
"""
from __future__ import annotations

import asyncio
import json
import os
import sys
from getpass import getpass

from .config import settings
from .lennox_service import LennoxCloud, LennoxService, LoginRejected, new_app_id
from .safe_errors import safe_error


def main() -> None:
    target = LennoxService(settings).login_file
    email = input("Lennox app email: ").strip()
    password = getpass("Lennox app password (nothing shows as you type): ")
    app_id = new_app_id()
    print("Signing in (up to 30 seconds)...")
    cloud = LennoxCloud(email, password, app_id)
    try:
        zone = asyncio.run(cloud.read())
    except LoginRejected as exc:
        sys.exit(f"{exc}. Nothing was saved. Check the email and password, then run this again.")
    except Exception as exc:
        sys.exit(f"That did not work: {type(exc).__name__}: {safe_error(exc)}. Nothing was saved.")
    target.parent.mkdir(parents=True, exist_ok=True)
    temp = target.with_suffix(".tmp")
    with os.fdopen(os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w", encoding="utf-8") as f:
        json.dump({"email": email, "password": password, "app_id": app_id}, f)
    os.replace(temp, target)
    print(f"Saved. The thermostat reads {zone['temp_f']}°F. The dashboard shows it within a minute.")
    print(f"Its Wi-Fi address (MAC): {cloud.mac or 'not given by Lennox'}")


if __name__ == "__main__":
    try:
        main()
    except (KeyboardInterrupt, EOFError):
        sys.exit("\nStopped. Nothing was saved.")
