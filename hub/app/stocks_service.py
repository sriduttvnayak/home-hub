from __future__ import annotations

import asyncio
import json
import logging
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from zoneinfo import ZoneInfo

import httpx

from .config import Settings

logger = logging.getLogger("hub.stocks")

YAHOO_CHART_URL = "https://query1.finance.yahoo.com/v8/finance/chart/{symbol}"
YAHOO_HEADERS = {"User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)"}

# Pinned (always shown in Today view — 6 tiles = clean 3x2 grid)
PINNED_TICKERS: List[Tuple[str, str, str]] = [
    ("^IXIC", "NASDAQ", "Nasdaq"),
    ("^DJI", "DOW", "Dow Jones"),
    ("^GSPC", "S&P 500", "S&P 500"),
    ("VXUS", "VXUS", "Intl Stock ETF"),
    ("VTI", "VTI", "Total US Stock"),
    ("BND", "BND", "Total Bond ETF"),
]

# Rotating watchlist (12 stocks = 4 pages of 3)
WATCHLIST_TICKERS: List[Tuple[str, str, str]] = [
    ("AMZN", "AMZN", "Amazon"),
    ("META", "META", "Meta"),
    ("JPM", "JPM", "JPMorgan"),
    ("MSFT", "MSFT", "Microsoft"),
    ("AAPL", "AAPL", "Apple"),
    ("GOOGL", "GOOGL", "Google"),
    ("BRK-B", "BRK.B", "Berkshire"),
    ("AVGO", "AVGO", "Broadcom"),
    ("CRM", "CRM", "Salesforce"),
    ("NVDA", "NVDA", "NVIDIA"),
    ("UNH", "UNH", "UnitedHealth"),
    ("COST", "COST", "Costco"),
]


def compute_us_market_state() -> str:
    """Return US equity market session label based on America/New_York time."""
    ny = datetime.now(ZoneInfo("America/New_York"))
    if ny.weekday() >= 5:  # Sat/Sun
        return "Closed"
    mins = ny.hour * 60 + ny.minute
    if 4 * 60 <= mins < 9 * 60 + 30:
        return "Pre-Market"
    if 9 * 60 + 30 <= mins < 16 * 60:
        return "Open"
    if 16 * 60 <= mins < 20 * 60:
        return "After Hours"
    return "Closed"


async def _fetch_one_quote(
    client: httpx.AsyncClient,
    symbol: str,
    display_sym: str,
    name: str,
) -> Optional[Dict[str, Any]]:
    try:
        resp = await client.get(
            YAHOO_CHART_URL.format(symbol=symbol),
            params={"interval": "15m", "range": "1d"},
            headers=YAHOO_HEADERS,
        )
        resp.raise_for_status()
        result_list = (resp.json().get("chart") or {}).get("result") or []
        if not result_list:
            return None
        res = result_list[0]
        meta = res.get("meta") or {}
        price = meta.get("regularMarketPrice")
        prev = meta.get("chartPreviousClose") or meta.get("previousClose")
        if price is None:
            return None

        price_f = float(price)
        prev_f = float(prev) if prev else price_f
        change = price_f - prev_f
        change_pct = (change / prev_f * 100.0) if prev_f else 0.0

        # Extract compact sparkline closes
        quote_block = ((res.get("indicators") or {}).get("quote") or [{}])[0]
        raw_closes = [round(float(c), 2) for c in (quote_block.get("close") or []) if c is not None]
        if len(raw_closes) > 24:
            step = len(raw_closes) / 24
            raw_closes = [raw_closes[int(i * step)] for i in range(24)]

        return {
            "symbol": symbol,
            "display": display_sym,
            "name": name,
            "price": round(price_f, 2),
            "prev_close": round(prev_f, 2),
            "change": round(change, 2),
            "change_pct": round(change_pct, 2),
            "sparkline": raw_closes,
        }
    except Exception as exc:
        logger.warning("Quote fetch failed for %s: %s", symbol, exc)
        return None


class StocksService:
    """Polls live quotes & daily change for pinned indices/ETFs and rotating watchlist."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.cache_file = Path(settings.cache_dir) / "stocks_cache.json"
        self.cache_file.parent.mkdir(parents=True, exist_ok=True)
        self._latest: Optional[Dict[str, Any]] = self._load_cache()

    def _load_cache(self) -> Optional[Dict[str, Any]]:
        if self.cache_file.exists():
            try:
                return json.loads(self.cache_file.read_text(encoding="utf-8"))
            except Exception:
                return None
        return None

    def get_cached(self) -> Dict[str, Any]:
        if self._latest:
            out = dict(self._latest)
            out["market_state"] = compute_us_market_state()
            return out
        return {
            "market_state": compute_us_market_state(),
            "synced_at_utc": None,
            "pinned": [],
            "watchlist": [],
        }

    async def refresh(self) -> Dict[str, Any]:
        async with httpx.AsyncClient(timeout=12.0, follow_redirects=True) as client:
            pinned_tasks = [
                _fetch_one_quote(client, sym, disp, name)
                for sym, disp, name in PINNED_TICKERS
            ]
            watch_tasks = [
                _fetch_one_quote(client, sym, disp, name)
                for sym, disp, name in WATCHLIST_TICKERS
            ]
            pinned_res = await asyncio.gather(*pinned_tasks)
            watch_res = await asyncio.gather(*watch_tasks)

        pinned = [x for x in pinned_res if x is not None]
        watchlist = [x for x in watch_res if x is not None]

        # If network blipped and everything failed, preserve last cached quotes
        if not pinned and not watchlist and self._latest:
            return self.get_cached()

        payload = {
            "market_state": compute_us_market_state(),
            "synced_at_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "pinned": pinned,
            "watchlist": watchlist,
        }
        self._latest = payload
        try:
            self.cache_file.write_text(json.dumps(payload), encoding="utf-8")
        except Exception:
            pass
        return payload
