"""Small shared file helpers: mtime-cached YAML reads and atomic owner-only JSON writes."""
from __future__ import annotations

import copy
import json
import os
import threading
from pathlib import Path
from typing import Any, Dict, Tuple

import yaml

_YAML_LOCK = threading.Lock()
_YAML_CACHE: Dict[str, Tuple[int, int, Any]] = {}  # path -> (mtime_ns, size, parsed)


def load_yaml_cached(path: str | Path) -> Any:
    """Parse a YAML file only when its mtime or size changes; returns a safe copy."""
    p = Path(path)
    st = p.stat()
    key = str(p)
    sig = (st.st_mtime_ns, st.st_size)
    with _YAML_LOCK:
        hit = _YAML_CACHE.get(key)
        if hit is not None and (hit[0], hit[1]) == sig:
            return copy.deepcopy(hit[2])
    parsed = yaml.safe_load(p.read_text(encoding="utf-8"))
    with _YAML_LOCK:
        if len(_YAML_CACHE) > 32:
            _YAML_CACHE.clear()
        _YAML_CACHE[key] = (sig[0], sig[1], parsed)
    return copy.deepcopy(parsed)


def write_private_json(target: Path, payload: Any) -> None:
    """Write JSON atomically with owner-only (0600) permissions from creation."""
    target.parent.mkdir(parents=True, exist_ok=True)
    tmp = target.with_suffix(target.suffix + ".tmp")
    tmp.unlink(missing_ok=True)
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(payload, f)
        os.replace(tmp, target)
    except Exception:
        tmp.unlink(missing_ok=True)
        raise
