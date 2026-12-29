"""Reads the app keys kept in private_keys/, which git ignores because the repo is public."""
from pathlib import Path

FOLDER = Path(__file__).parent / "private_keys"


def read_private_key(name: str) -> str:
    try:
        return (FOLDER / name).read_text(encoding="utf-8").strip()
    except FileNotFoundError:
        raise RuntimeError(f"Missing hub/app/private_keys/{name}: copy it from another checkout or a backup") from None
