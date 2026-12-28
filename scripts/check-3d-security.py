#!/usr/bin/env python3
"""Security check for the 3D routine pictures. Standard library only.

1. Looks up the vendored three.js version in the OSV.dev vulnerability database.
2. Confirms the vendored files are byte-for-byte the ones published on npm.
3. Flags risky code (eval, raw HTML, network calls, outside URLs) in our own 3D files.

Exits 0 if clean, 1 if something was found, 2 if a check could not be completed.
"""
from __future__ import annotations

import base64
import hashlib
import io
import json
import re
import sys
import tarfile
import urllib.request
from pathlib import Path
from typing import List

STATIC = Path(__file__).resolve().parents[1] / "hub/app/static"
OWN_FILES = ["routine3d.js", "routine-bake.js", "routine-clay.js", "routine-kit.js", "routine-models.js"]
RISKY = re.compile(
    r"\beval\s*\(|\bFunction\s*\(|\b(?:inner|outer)HTML\b|insertAdjacentHTML|document\.write"
    r"|\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|https?://|[\"'`]//"
)


def fetch(url: str, body: dict | None = None) -> bytes:
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read()


def known_vulnerabilities(version: str) -> List[str]:
    query = {"version": version, "package": {"name": "three", "ecosystem": "npm"}}
    found = json.loads(fetch("https://api.osv.dev/v1/query", query)).get("vulns", [])
    return [f"three {version}: {v['id']} {v.get('summary', '')} https://osv.dev/{v['id']}" for v in found]


def changed_files(folder: Path, version: str) -> List[str]:
    dist = json.loads(fetch(f"https://registry.npmjs.org/three/{version}"))["dist"]
    package = fetch(dist["tarball"])
    if "sha512-" + base64.b64encode(hashlib.sha512(package).digest()).decode() != dist["integrity"]:
        return [f"three {version}: the npm download does not match its published checksum"]
    problems = []
    with tarfile.open(fileobj=io.BytesIO(package)) as tar:
        published = {m.name: m for m in tar.getmembers() if m.isfile()}
        for path in sorted(p for p in folder.rglob("*") if p.is_file() and p.name != ".DS_Store"):
            rel = path.relative_to(folder).as_posix()
            member = published.get(f"package/build/{rel}") or published.get(f"package/{rel}")
            if member is None:
                problems.append(f"{folder.name}/{rel}: not part of the npm package")
            elif tar.extractfile(member).read() != path.read_bytes():
                problems.append(f"{folder.name}/{rel}: differs from the npm package")
    return problems


def risky_code() -> List[str]:
    paths = [STATIC / "js" / name for name in OWN_FILES] + sorted((STATIC / "js/pictures").glob("*.js"))
    return [
        f"{p.relative_to(STATIC)}:{n}: risky code `{m.group()}`"
        for p in paths if p.exists()
        for n, line in enumerate(p.read_text().splitlines(), 1)
        for m in RISKY.finditer(line)
    ]


def main() -> int:
    folders = sorted((STATIC / "vendor").glob("three-*"))
    if not folders:
        print("ERROR: no three.js folder found under hub/app/static/vendor/")
        return 2
    problems, incomplete = risky_code(), False
    for folder in folders:
        version = folder.name[len("three-"):]
        for check in (lambda: known_vulnerabilities(version), lambda: changed_files(folder, version)):
            try:
                problems += check()
            except (OSError, ValueError, KeyError, tarfile.TarError) as e:
                print(f"ERROR: could not finish checking three {version}: {e!r}")
                incomplete = True
    for p in problems:
        print(f"PROBLEM: {p}")
    if problems:
        return 1
    if incomplete:
        return 2
    print(f"OK: {', '.join(f.name for f in folders)} and our 3D files are clean.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
