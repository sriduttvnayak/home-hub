#!/usr/bin/env python3
"""Stops keys from reaching the public repo. Checks what git would commit; prints where a key is, never the key.

Runs before each commit (.githooks/pre-commit) and in GitHub Actions.
"""
import re
import subprocess
import sys

BAD_FILE = re.compile(r"(^|/)(\.env|id_(rsa|dsa|ecdsa|ed25519))$|(^|/)private_keys/|\.(pem|key|p12|pfx|jks|keystore|ppk)$", re.I)
SKIP = ("hub/app/static/vendor/",)  # minified three.js, checked by check-3d-security.py
RULES = {
    "a private key or certificate": re.compile(r"-----BEGIN [A-Z ]*(PRIVATE KEY|CERTIFICATE)"),
    "a long encoded block, such as a certificate": re.compile(r"(?<!base64,)(?<![A-Za-z0-9+/])[A-Za-z0-9+/]{200,}={0,2}"),
    "a 32-byte or longer hex key": re.compile(r"(?<![0-9A-Za-z])[0-9a-fA-F]{64,}(?![0-9A-Za-z])"),
    "a service token": re.compile(r"\b(gh[pousr]_[A-Za-z0-9]{30,}|github_pat_\w{30,}|sk-[\w-]{30,}|AKIA[A-Z0-9]{16}|AIza[\w-]{35}|xox[abprs]-[\w-]{20,})"),
}


def git(*args: str) -> bytes:
    return subprocess.run(["git", *args], check=True, stdout=subprocess.PIPE).stdout


def main() -> int:
    found = []
    for path in git("ls-files", "--cached", "--full-name", "-z", ":/").decode().split("\0"):
        if not path or path.startswith(SKIP):
            continue
        if BAD_FILE.search(path):
            found.append(f"{path}: a private file")
            continue
        try:
            text = git("show", f":{path}").decode("utf-8")
        except (UnicodeDecodeError, subprocess.CalledProcessError):
            continue  # a picture or other binary
        for number, line in enumerate(text.splitlines(), 1):
            found += [f"{path}:{number}: {what}" for what, rule in RULES.items() if rule.search(line)]
    if found:
        print("Blocked: these look like keys, and this repo is public.\n  " + "\n  ".join(found))
        print("Move them to .env or hub/app/private_keys/, which git ignores.")
        return 1
    print("OK: no keys found.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
