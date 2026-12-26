from __future__ import annotations

import asyncio
import logging
import os
import shutil
import time
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Set
from zoneinfo import ZoneInfo

from fastapi import FastAPI, Query, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from .calendar_service import CalendarService
from .commute_service import CommuteService
from .config import settings
from .db import HubDatabase
from .dyson_service import DysonService
from .mqtt_worker import MQTTWorker, TOPIC_HEALTH, TOPIC_TELEMETRY
from .sim_publisher import build_sim_payloads, generate_seed_series
from .stocks_service import StocksService, compute_us_market_state
from .weather_service import WeatherService
from .winix_service import WinixService
from .wyze_service import WyzePlugService

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
# Silence per-request URL logs so private .ics URLs & device IDs never leak into Docker logs
logging.getLogger("httpx").setLevel(logging.WARNING)
logging.getLogger("httpcore").setLevel(logging.WARNING)
logger = logging.getLogger("hub.main")

STATIC_DIR = Path(__file__).parent / "static"
START_TIME = time.monotonic()
BOOT_ID = uuid.uuid4().hex[:10]


class ConnectionManager:
    def __init__(self) -> None:
        self._connections: Set[WebSocket] = set()

    async def connect(self, ws: WebSocket) -> None:
        await ws.accept()
        self._connections.add(ws)

    def disconnect(self, ws: WebSocket) -> None:
        self._connections.discard(ws)

    async def broadcast(self, message: Dict[str, Any]) -> None:
        dead: List[WebSocket] = []
        for ws in list(self._connections):
            try:
                await ws.send_json(message)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self._connections.discard(ws)


def _read_pi_cpu_temp_c() -> Optional[float]:
    thermal = Path("/sys/class/thermal/thermal_zone0/temp")
    if thermal.exists():
        try:
            return round(int(thermal.read_text().strip()) / 1000.0, 1)
        except Exception:
            return None
    return None


def _read_pi_metrics() -> Dict[str, Any]:
    """Read live Pi 5 host metrics from /proc & /sys (zero extra dependencies)."""
    metrics: Dict[str, Any] = {
        "cpu_temp_c": _read_pi_cpu_temp_c(),
        "cpu_load_pct": None,
        "ram_used_pct": None,
        "ram_used_gb": None,
        "ram_total_gb": None,
        "disk_used_pct": None,
        "host_uptime_s": None,
        "fan_rpm": None,
        "wifi_rssi_dbm": None,
        "wifi_signal_pct": None,
        "undervoltage": None,
    }
    try:
        load1 = float(Path("/proc/loadavg").read_text().split()[0])
        cores = os.cpu_count() or 4
        metrics["cpu_load_pct"] = min(100, round((load1 / cores) * 100))
    except Exception:
        pass

    try:
        mem: Dict[str, int] = {}
        for line in Path("/proc/meminfo").read_text().splitlines():
            parts = line.split(":")
            if len(parts) == 2:
                val = parts[1].strip().split()[0]
                if val.isdigit():
                    mem[parts[0]] = int(val)  # kB
        total_kb = mem.get("MemTotal", 0)
        avail_kb = mem.get("MemAvailable", mem.get("MemFree", 0))
        if total_kb > 0:
            used_kb = max(0, total_kb - avail_kb)
            metrics["ram_used_pct"] = round((used_kb / total_kb) * 100)
            metrics["ram_used_gb"] = round(used_kb / (1024 * 1024), 1)
            metrics["ram_total_gb"] = round(total_kb / (1024 * 1024), 1)
    except Exception:
        pass

    try:
        metrics["host_uptime_s"] = int(float(Path("/proc/uptime").read_text().split()[0]))
    except Exception:
        pass

    try:
        usage = shutil.disk_usage("/data")
        if usage.total > 0:
            metrics["disk_used_pct"] = round((usage.used / usage.total) * 100)
    except Exception:
        pass

    # Active Cooler Fan RPM (pwmfan) & Power Undervoltage Alarm (rpi_volt) via hwmon
    try:
        hwmon_root = Path("/sys/class/hwmon")
        if hwmon_root.exists():
            for entry in hwmon_root.iterdir():
                name_file = entry / "name"
                if not name_file.exists():
                    continue
                name = name_file.read_text().strip()
                if name == "pwmfan":
                    fan_file = entry / "fan1_input"
                    if fan_file.exists():
                        metrics["fan_rpm"] = int(fan_file.read_text().strip())
                elif name == "rpi_volt":
                    alarm_file = entry / "in0_lcrit_alarm"
                    if alarm_file.exists():
                        metrics["undervoltage"] = int(alarm_file.read_text().strip()) != 0
    except Exception:
        pass

    # Wi-Fi signal strength (% + dBm) on wlan0 from mounted host /proc/1/net/wireless
    try:
        for wpath in (Path("/host/proc_net/wireless"), Path("/proc/net/wireless")):
            if not wpath.exists():
                continue
            for line in wpath.read_text().splitlines():
                if "wlan0:" in line:
                    cols = line.split()
                    if len(cols) >= 4:
                        link_q = float(cols[2].rstrip("."))
                        rssi = int(float(cols[3].rstrip(".")))
                        metrics["wifi_rssi_dbm"] = rssi
                        if 0 < link_q <= 70:
                            metrics["wifi_signal_pct"] = min(100, round((link_q / 70.0) * 100))
                        else:
                            metrics["wifi_signal_pct"] = max(0, min(100, round((rssi + 90) * 100 / 60)))
                        break
            if metrics["wifi_signal_pct"] is not None:
                break
    except Exception:
        pass

    return metrics


ws_manager = ConnectionManager()
db = HubDatabase(settings.db_path)
calendar_service = CalendarService(settings)
weather_service = WeatherService(settings)
winix_service = WinixService(settings)
dyson_service = DysonService(settings)
stocks_service = StocksService(settings)
commute_service = CommuteService(settings)
wyze_service = WyzePlugService(settings)
mqtt_worker = MQTTWorker(settings, db, ws_manager.broadcast)


async def _calendar_loop() -> None:
    while True:
        try:
            data = await calendar_service.refresh()
            await ws_manager.broadcast({"type": "calendar_update", "data": data})
        except Exception as exc:
            logger.warning("Calendar loop error: %s", exc)
        await asyncio.sleep(settings.calendar_refresh_seconds)


async def _weather_loop() -> None:
    while True:
        try:
            data = await weather_service.refresh()
            await ws_manager.broadcast({"type": "weather_update", "data": data})
        except Exception as exc:
            logger.warning("Weather loop error: %s", exc)
        await asyncio.sleep(settings.weather_refresh_seconds)


async def _winix_loop() -> None:
    while True:
        try:
            data = await winix_service.refresh()
            await ws_manager.broadcast({"type": "winix_update", "data": data})
        except Exception as exc:
            logger.warning("Winix loop error: %s", exc)
        await asyncio.sleep(settings.winix_refresh_seconds)


async def _dyson_loop() -> None:
    while True:
        try:
            data = await dyson_service.refresh()
            await ws_manager.broadcast({"type": "dyson_update", "data": data})
        except Exception as exc:
            logger.warning("Dyson loop error: %s", exc)
        await asyncio.sleep(settings.dyson_refresh_seconds)


async def _stocks_loop() -> None:
    while True:
        try:
            data = await stocks_service.refresh()
            await ws_manager.broadcast({"type": "stocks_update", "data": data})
        except Exception as exc:
            logger.warning("Stocks loop error: %s", exc)
        # Poll every 3 min while US market is open/extended, every 15 min when closed
        interval = 180 if compute_us_market_state() != "Closed" else 900
        await asyncio.sleep(interval)


async def _commute_loop() -> None:
    """Refresh Get Around driving times once every 30 minutes between 7:00 AM and 8:00 PM."""
    while True:
        try:
            cached_routes = commute_service.get_cached().get("routes") or []
            if commute_service.is_in_active_window() or not cached_routes:
                data = await commute_service.refresh()
                await ws_manager.broadcast({"type": "commute_update", "data": data})
        except Exception as exc:
            logger.warning("Commute loop error: %s", exc)
        await asyncio.sleep(1800)  # 30 minutes


async def _maintenance_loop() -> None:
    """Broadcast stale transitions every 60s & run nightly 02:30 compressed SQLite backup."""
    last_status: Optional[str] = None
    last_backup_day: Optional[str] = None
    tz = ZoneInfo(settings.timezone)

    while True:
        try:
            state = db.get_latest_pond_state(settings.pond_stale_minutes)
            cur_status = state["effective_status"]
            if last_status is not None and cur_status != last_status:
                await ws_manager.broadcast({"type": "pond_update", "data": state})
            last_status = cur_status

            now_local = datetime.now(tz)
            today_key = now_local.date().isoformat()
            if now_local.hour == 2 and now_local.minute >= 30 and last_backup_day != today_key:
                path = await asyncio.to_thread(db.backup_database, settings.backup_dir)
                logger.info("Nightly SQLite backup written to %s", path)
                last_backup_day = today_key
        except Exception as exc:
            logger.warning("Maintenance loop error: %s", exc)
        await asyncio.sleep(60)


@asynccontextmanager
async def lifespan(app: FastAPI):
    loop = asyncio.get_running_loop()
    mqtt_worker.start(loop)
    tasks = [
        asyncio.create_task(_calendar_loop()),
        asyncio.create_task(_weather_loop()),
        asyncio.create_task(_winix_loop()),
        asyncio.create_task(_dyson_loop()),
        asyncio.create_task(_stocks_loop()),
        asyncio.create_task(_commute_loop()),
        asyncio.create_task(_maintenance_loop()),
    ]
    yield
    for t in tasks:
        t.cancel()
    mqtt_worker.stop()


app = FastAPI(title=settings.hub_name, lifespan=lifespan)


@app.middleware("http")
async def _no_cache_static(request, call_next):
    response = await call_next(request)
    path = request.url.path
    if path == "/" or path.startswith("/static/"):
        response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
        response.headers["Pragma"] = "no-cache"
    return response


app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


@app.get("/config-logos/{filename}", include_in_schema=False)
async def config_logo(filename: str):
    from fastapi import HTTPException

    safe_name = Path(filename).name
    target = Path(settings.logos_dir) / safe_name
    if not safe_name or safe_name != filename or not target.is_file():
        raise HTTPException(status_code=404, detail="Logo not found")
    return FileResponse(target)


@app.get("/", include_in_schema=False)
async def index() -> FileResponse:
    return FileResponse(STATIC_DIR / "index.html")


@app.get("/manifest.json", include_in_schema=False)
async def manifest() -> FileResponse:
    return FileResponse(STATIC_DIR / "manifest.json")


@app.get("/api/health")
async def api_health() -> Dict[str, Any]:
    tz = ZoneInfo(settings.timezone)
    now_local = datetime.now(tz)
    pi = _read_pi_metrics()
    return {
        "status": "ok",
        "boot_id": BOOT_ID,
        "hub_name": settings.hub_name,
        "uptime_s": int(time.monotonic() - START_TIME),
        "cpu_temp_c": pi["cpu_temp_c"],
        "pi": pi,
        "mqtt_connected": mqtt_worker.connected,
        "mqtt_error": mqtt_worker.last_error,
        "server_time_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "server_time_local": now_local.isoformat(),
        "timezone": settings.timezone,
        "kiosk": {
            "night_start_hour": settings.night_start_hour,
            "night_end_hour": settings.night_end_hour,
            "reload_hour": settings.reload_hour,
        },
    }


@app.get("/api/calendar")
async def api_calendar() -> Dict[str, Any]:
    return calendar_service.get_cached()


@app.post("/api/calendar/refresh")
async def api_calendar_refresh() -> Dict[str, Any]:
    data = await calendar_service.refresh()
    await ws_manager.broadcast({"type": "calendar_update", "data": data})
    return data


@app.get("/api/weather")
async def api_weather() -> Dict[str, Any]:
    return weather_service.get_cached()


@app.get("/api/winix")
async def api_winix() -> Dict[str, Any]:
    return winix_service.get_cached()


@app.post("/api/winix/refresh")
async def api_winix_refresh() -> Dict[str, Any]:
    data = await winix_service.refresh()
    await ws_manager.broadcast({"type": "winix_update", "data": data})
    return data


@app.get("/api/dyson")
async def api_dyson() -> Dict[str, Any]:
    return dyson_service.get_cached()


@app.post("/api/dyson/refresh")
async def api_dyson_refresh() -> Dict[str, Any]:
    data = await dyson_service.refresh()
    await ws_manager.broadcast({"type": "dyson_update", "data": data})
    return data


@app.get("/api/stocks")
async def api_stocks() -> Dict[str, Any]:
    return stocks_service.get_cached()


@app.post("/api/stocks/refresh")
async def api_stocks_refresh() -> Dict[str, Any]:
    data = await stocks_service.refresh()
    await ws_manager.broadcast({"type": "stocks_update", "data": data})
    return data


@app.get("/api/commute")
async def api_commute() -> Dict[str, Any]:
    return commute_service.get_cached()


@app.post("/api/commute/refresh")
async def api_commute_refresh() -> Dict[str, Any]:
    data = await commute_service.refresh()
    await ws_manager.broadcast({"type": "commute_update", "data": data})
    return data


@app.get("/api/plug/status")
async def api_plug_status(refresh: bool = Query(default=False)) -> Dict[str, Any]:
    if refresh:
        data = await wyze_service.refresh()
        await ws_manager.broadcast({"type": "plug_update", "data": data})
        return data
    return wyze_service.get_cached()


@app.post("/api/plug/on")
async def api_plug_on(
    battery_pct: Optional[int] = Query(default=None, ge=0, le=100),
    source: str = Query(default="shortcut"),
) -> Dict[str, Any]:
    data = await wyze_service.set_power(True, battery_pct=battery_pct, source=source)
    await ws_manager.broadcast({"type": "plug_update", "data": data})
    return data


@app.post("/api/plug/off")
async def api_plug_off(
    battery_pct: Optional[int] = Query(default=None, ge=0, le=100),
    source: str = Query(default="shortcut"),
) -> Dict[str, Any]:
    data = await wyze_service.set_power(False, battery_pct=battery_pct, source=source)
    await ws_manager.broadcast({"type": "plug_update", "data": data})
    return data


@app.get("/api/pond/state")
async def api_pond_state() -> Dict[str, Any]:
    return db.get_latest_pond_state(settings.pond_stale_minutes)


@app.get("/api/pond/history")
async def api_pond_history(
    hours: int = Query(default=24, ge=1, le=336),
    include_sim: bool = Query(default=True),
) -> Dict[str, Any]:
    points = db.get_pond_history(hours=hours, include_sim=include_sim)
    return {"hours": hours, "count": len(points), "points": points}


class SimRequest(BaseModel):
    mode: str = "ok"  # ok | warn | critical | fault | safe_mode | offline | seed24h | seed7d


@app.post("/api/pond/simulate")
async def api_pond_simulate(req: SimRequest) -> Dict[str, Any]:
    mode = req.mode.lower()
    if mode in ("seed24h", "seed7d"):
        hours = 24 if mode == "seed24h" else 168
        step = 15 if mode == "seed24h" else 60
        for row in generate_seed_series(hours=hours, interval_minutes=step):
            db.insert_telemetry(row)
        _, health = build_sim_payloads(mode="ok")
        db.insert_health(health)
    else:
        telemetry, health = build_sim_payloads(mode=mode)
        # Publish SIM payloads without retain so they never resurrect after container restarts
        if mqtt_worker.connected:
            mqtt_worker.publish(TOPIC_TELEMETRY, telemetry, retain=False)
            mqtt_worker.publish(TOPIC_HEALTH, health, retain=False)
            await asyncio.sleep(0.15)
        else:
            db.insert_telemetry(telemetry)
            db.insert_health(health)

    state = db.get_latest_pond_state(settings.pond_stale_minutes)
    await ws_manager.broadcast({"type": "pond_update", "data": state})
    return state


@app.delete("/api/pond/sim")
async def api_pond_clear_sim() -> Dict[str, Any]:
    res = db.clear_sim_data()
    # Also purge any retained MQTT messages so SIM data cannot re-populate on reconnect
    mqtt_worker.clear_retained(TOPIC_TELEMETRY)
    mqtt_worker.clear_retained(TOPIC_HEALTH)
    state = db.get_latest_pond_state(settings.pond_stale_minutes)
    await ws_manager.broadcast({"type": "pond_update", "data": state})
    return {"cleared": res, "state": state}


@app.websocket("/ws")
async def websocket_endpoint(ws: WebSocket) -> None:
    await ws_manager.connect(ws)
    try:
        # Send immediate initial snapshot on connect
        await ws.send_json(
            {
                "type": "snapshot",
                "data": {
                    "calendar": calendar_service.get_cached(),
                    "weather": weather_service.get_cached(),
                    "winix": winix_service.get_cached(),
                    "dyson": dyson_service.get_cached(),
                    "stocks": stocks_service.get_cached(),
                    "commute": commute_service.get_cached(),
                    "plug": wyze_service.get_cached(),
                    "pond": db.get_latest_pond_state(settings.pond_stale_minutes),
                },
            }
        )
        while True:
            text = await ws.receive_text()
            if text == "ping":
                await ws.send_text("pong")
    except WebSocketDisconnect:
        ws_manager.disconnect(ws)
    except Exception:
        ws_manager.disconnect(ws)
