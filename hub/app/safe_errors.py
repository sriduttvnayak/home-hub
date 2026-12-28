from __future__ import annotations

import re

import httpx

# Full URLs in any scheme (https, webcal, caldav…) plus the bare path urllib3 prints after "with url:"
_URL_RE = re.compile(r"\b[a-z][a-z0-9+.\-]*://[^\s'\"<>]+", re.IGNORECASE)
_URL_PATH_RE = re.compile(r"(with url: )\S+", re.IGNORECASE)


def redact_urls(text: str) -> str:
    """Hide URLs, which may embed private .ics tokens, API keys, device IDs, or home coordinates."""
    return _URL_PATH_RE.sub(r"\1[hidden]", _URL_RE.sub("[url hidden]", text))


def safe_error(exc: BaseException) -> str:
    """Describe an upstream failure without its URL, for logs and API responses."""
    if isinstance(exc, httpx.HTTPStatusError):
        return f"HTTP {exc.response.status_code} {exc.response.reason_phrase}".strip()
    return redact_urls(str(exc)) or type(exc).__name__
