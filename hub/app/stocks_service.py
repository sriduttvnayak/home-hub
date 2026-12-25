from __future__ import annotations

import asyncio
import json
import logging
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from zoneinfo import ZoneInfo

import httpx
import yaml

from .config import Settings

logger = logging.getLogger("hub.stocks")

YAHOO_CHART_URL = "https://query1.finance.yahoo.com/v8/finance/chart/{symbol}"
YAHOO_HEADERS = {"User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)"}

# Default generic placeholders (override privately in gitignored config/stocks.yaml)
PINNED_TICKERS: List[Tuple[str, str, str]] = [
    ("^IXIC", "NASDAQ", "Nasdaq"),
    ("^DJI", "DOW", "Dow Jones"),
    ("^GSPC", "S&P 500", "S&P 500"),
    ("VTI", "VTI", "Total US Stock"),
    ("VXUS", "VXUS", "Intl Stock ETF"),
    ("BND", "BND", "Total Bond ETF"),
]

WATCHLIST_TICKERS: List[Tuple[str, str, str]] = [
    ("AAPL", "AAPL", "Apple"),
    ("MSFT", "MSFT", "Microsoft"),
    ("GOOGL", "GOOGL", "Alphabet"),
    ("AMZN", "AMZN", "Amazon"),
    ("NVDA", "NVDA", "NVIDIA"),
    ("META", "META", "Meta"),
]

DEFAULT_RAIL_SYMBOLS: List[str] = ["^IXIC", "^DJI", "^GSPC", "VTI", "VXUS"]


# Official NYSE / NASDAQ full-day market holidays (2026–2028)
US_MARKET_HOLIDAYS = {
    # 2026
    "2026-01-01", "2026-01-19", "2026-02-16", "2026-04-03", "2026-05-25",
    "2026-06-19", "2026-07-03", "2026-09-07", "2026-11-26", "2026-12-25",
    # 2027
    "2027-01-01", "2027-01-18", "2027-02-15", "2027-03-26", "2027-05-31",
    "2027-06-18", "2027-07-05", "2027-09-06", "2027-11-25", "2027-12-24",
    # 2028
    "2028-01-17", "2028-02-21", "2028-04-14", "2028-05-29", "2028-06-19",
    "2028-07-04", "2028-09-04", "2028-11-23", "2028-12-25",
}


def compute_us_market_state(latest_trade_ts: Optional[int] = None) -> str:
    """Return 'Open' ONLY when US equity market is genuinely open (non-holiday, regular hours)."""
    ny = datetime.now(ZoneInfo("America/New_York"))
    if ny.weekday() >= 5 or ny.date().isoformat() in US_MARKET_HOLIDAYS:
        return "Closed"
    mins = ny.hour * 60 + ny.minute
    if 9 * 60 + 30 <= mins < 16 * 60:
        # Extra safety: if Yahoo's last regular trade timestamp is >35 min stale (e.g. early close), mark Closed
        if latest_trade_ts:
            age_s = datetime.now(timezone.utc).timestamp() - float(latest_trade_ts)
            if age_s > 2100:
                return "Closed"
        return "Open"
    if 4 * 60 <= mins < 9 * 60 + 30:
        return "Pre-Market"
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
            "market_time": meta.get("regularMarketTime"),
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

    def _load_ticker_config(
        self,
    ) -> Tuple[List[Tuple[str, str, str]], List[Tuple[str, str, str]], List[str]]:
        path = Path(self.settings.stocks_file)
        if path.exists():
            try:
                raw = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
                if isinstance(raw, dict):
                    def _parse(items: Any, fallback: List[Tuple[str, str, str]]) -> List[Tuple[str, str, str]]:
                        if not isinstance(items, list) or not items:
                            return fallback
                        out: List[Tuple[str, str, str]] = []
                        for it in items:
                            if isinstance(it, dict) and it.get("symbol"):
                                sym = str(it["symbol"])
                                out.append((sym, str(it.get("display") or sym), str(it.get("name") or sym)))
                        return out or fallback

                    pinned = _parse(raw.get("pinned"), PINNED_TICKERS)
                    watch = _parse(raw.get("watchlist"), WATCHLIST_TICKERS)
                    rail = raw.get("rail_symbols")
                    rail_list = [str(s) for s in rail] if isinstance(rail, list) and rail else [s for s, _, _ in pinned[:5]]
                    return pinned, watch, rail_list
            except Exception as exc:
                logger.warning("Failed reading stocks config: %s", exc)
        return PINNED_TICKERS, WATCHLIST_TICKERS, DEFAULT_RAIL_SYMBOLS

    def get_cached(self) -> Dict[str, Any]:
        _, _, rail_symbols = self._load_ticker_config()
        if self._latest:
            out = dict(self._latest)
            latest_ts = max(
                (t.get("market_time") or 0 for t in (out.get("pinned") or [])),
                default=0,
            )
            out["market_state"] = compute_us_market_state(latest_ts or None)
            out.setdefault("rail_symbols", rail_symbols)
            return out
        return {
            "market_state": compute_us_market_state(),
            "synced_at_utc": None,
            "pinned": [],
            "watchlist": [],
            "rail_symbols": rail_symbols,
        }

    async def refresh(self) -> Dict[str, Any]:
        pinned_cfg, watch_cfg, rail_symbols = self._load_ticker_config()
        async with httpx.AsyncClient(timeout=12.0, follow_redirects=True) as client:
            pinned_tasks = [
                _fetch_one_quote(client, sym, disp, name)
                for sym, disp, name in pinned_cfg
            ]
            watch_tasks = [
                _fetch_one_quote(client, sym, disp, name)
                for sym, disp, name in watch_cfg
            ]
            pinned_res = await asyncio.gather(*pinned_tasks)
            watch_res = await asyncio.gather(*watch_tasks)

        prev_pinned = {t["symbol"]: t for t in ((self._latest or {}).get("pinned") or []) if "symbol" in t}
        prev_watch = {t["symbol"]: t for t in ((self._latest or {}).get("watchlist") or []) if "symbol" in t}

        pinned: List[Dict[str, Any]] = []
        for (sym, _, _), item in zip(pinned_cfg, pinned_res):
            if item is not None:
                pinned.append(item)
            elif sym in prev_pinned:
                pinned.append(prev_pinned[sym])

        watchlist: List[Dict[str, Any]] = []
        for (sym, _, _), item in zip(watch_cfg, watch_res):
            if item is not None:
                watchlist.append(item)
            elif sym in prev_watch:
                watchlist.append(prev_watch[sym])

        # If network blipped and everything failed, preserve last cached quotes
        if not pinned and not watchlist and self._latest:
            return self.get_cached()

        latest_ts = max((t.get("market_time") or 0 for t in pinned), default=0)
        payload = {
            "market_state": compute_us_market_state(latest_ts or None),
            "synced_at_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "pinned": pinned,
            "watchlist": watchlist,
            "rail_symbols": rail_symbols,
        }
        self._latest = payload
        try:
            self.cache_file.write_text(json.dumps(payload), encoding="utf-8")
        except Exception:
            pass
        return payload
