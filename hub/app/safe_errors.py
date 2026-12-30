from __future__ import annotations

import re

import httpx

# Full URLs in any scheme (https, webcal, caldav…) plus the bare path urllib3 prints after "with url:"
_URL_RE = re.compile(r"\b[a-z][a-z0-9+.\-]*://[^\s'\"<>]+", re.IGNORECASE)
_URL_PATH_RE = re.compile(r"(with url: )\S+", re.IGNORECASE)
_BEARER_RE = re.compile(r"\b(Bearer\s+)[A-Za-z0-9._\-+/=]{8,}", re.IGNORECASE)
_SECRET_KV_RE = re.compile(
    r"\b(api[_-]?key|access[_-]?token|refresh[_-]?token|id[_-]?token|password|passwd|secret|authorization)(\s*[:=]\s*)(['\"]?)[^\s,'\"&;}{]+(\3)",
    re.IGNORECASE,
)


def redact_urls(text: str) -> str:
    """Hide URLs and credential-like tokens so private .ics URLs, API keys, and tokens never leak."""
    cleaned = _URL_PATH_RE.sub(r"\1[hidden]", _URL_RE.sub("[url hidden]", text))
    cleaned = _BEARER_RE.sub(r"\1[hidden]", cleaned)
    return _SECRET_KV_RE.sub(r"\1\2\3[hidden]\4", cleaned)


def safe_error(exc: BaseException) -> str:
    """Describe an upstream failure without its URL, for logs and API responses."""
    if isinstance(exc, httpx.HTTPStatusError):
        return f"HTTP {exc.response.status_code} {exc.response.reason_phrase}".strip()
    return redact_urls(str(exc)) or type(exc).__name__
