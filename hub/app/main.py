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

from fastapi import FastAPI, Query, Response, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from .api_health import build_integrations_health
from .calendar_service import CalendarService
from .commute_service import CommuteService
from .config import settings
from .db import HubDatabase
from .devices_service import DevicesService
from .dyson_service import DysonService
from .mqtt_worker import MQTTWorker, TOPIC_HEALTH, TOPIC_TELEMETRY
from .pi_metrics import read_pi_metrics as _read_pi_metrics
from .safe_errors import safe_error
from .sim_publisher import build_sim_payloads, generate_seed_series
from .pickup_service import PickupService
from .routine_service import RoutineService
from .shark_service import SharkService
from .lennox_service import LennoxService
from .stocks_service import StocksService
from .todo_service import TodoError, TodoService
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
# Its warnings print whole device records, with their encryption keys. Only this part: deploy-and-check.sh counts the logins the SDK logs
logging.getLogger("wyze_sdk.models.devices").setLevel(logging.ERROR)
logger = logging.getLogger("hub.main")

STATIC_DIR = Path(__file__).parent / "static"
START_TIME = time.monotonic()
BOOT_ID = uuid.uuid4().hex[:10]


class ConnectionManager:
    def __init__(self) -> None:
        self._connections: Set[WebSocket] = set()
        self._dark: Set[WebSocket] = set()  # dashboards showing the black night screen

    async def connect(self, ws: WebSocket) -> None:
        await ws.accept()
        self._connections.add(ws)

    def disconnect(self, ws: WebSocket) -> None:
        self._connections.discard(ws)
        self._dark.discard(ws)

    def set_dark(self, ws: WebSocket, dark: bool) -> None:
        (self._dark.add if dark else self._dark.discard)(ws)

    def has_clients(self) -> bool:
        """True while someone can see a dashboard: one behind the black screen does not count."""
        return bool(self._connections - self._dark)

    async def broadcast(self, message: Dict[str, Any]) -> None:
        conns = list(self._connections)
        if not conns:
            return

        async def _send(ws: WebSocket) -> Optional[WebSocket]:
            try:
                await asyncio.wait_for(ws.send_json(message), timeout=5.0)
                return None
            except Exception:
                return ws

        results = await asyncio.gather(*(_send(ws) for ws in conns))
        for ws in results:
            if ws is not None:
                self.disconnect(ws)


ws_manager = ConnectionManager()
db = HubDatabase(settings.db_path)
commute_service = CommuteService(settings)
calendar_service = CalendarService(settings, commute_service)
weather_service = WeatherService(settings)
winix_service = WinixService(settings)
dyson_service = DysonService(settings)
shark_service = SharkService(settings)
lennox_service = LennoxService(settings)
stocks_service = StocksService(settings)
wyze_service = WyzePlugService(settings)


def _own_devices() -> Dict[str, Dict[str, Any]]:
    """MAC -> name and status of the devices the hub already reads."""
    out: Dict[str, Dict[str, Any]] = {}
    winix = winix_service.get_cached()
    for d in winix.get("devices") or []:
        is_on = None if winix.get("stale") else {"on": True, "off": False}.get(d.get("power"))
        out[d.get("mac") or ""] = {"name": d.get("alias"), "group": "air", "kind": "purifier", "is_on": is_on}
    dyson = dyson_service.get_cached()
    for d in dyson.get("devices") or []:
        temp = f"{d['temp_f']}°F" if d.get("temp_f") is not None and not dyson.get("error") else ""
        out[dyson_service.mac] = {"name": d.get("name"), "group": "air", "kind": "purifier", "detail": temp}
    shark = shark_service.get_cached()
    if shark.get("vacuum"):
        v = shark["vacuum"]
        detail = "" if shark["error"] else f"{'Charging' if v['charging'] else v['status'].capitalize()} · {v['battery_pct']}%"
        out[shark_service.mac] = {"name": v["name"], "group": "air", "kind": "vacuum", "detail": detail}
    lennox = lennox_service.get_cached()
    if lennox["thermostat"] and lennox_service.mac:
        t = lennox["thermostat"]
        out[lennox_service.mac] = {"name": t["name"], "group": "air", "kind": "thermostat", "online": not lennox["error"], "detail": "" if lennox["error"] else f"{t['temp_f']}°F"}
    return out


devices_service = DevicesService(settings, wyze_service.list_devices, _own_devices)
todo_service = TodoService(settings, db, lambda: calendar_service.get_cached().get("people") or [])
routine_service = RoutineService(settings, db)
pickup_service = PickupService(settings, db)
mqtt_worker = MQTTWorker(settings, db, ws_manager.broadcast)


def _is_night_quiet_hours(now_local: Optional[datetime] = None) -> bool:
    """True during kiosk Night Mode (default 10 PM – 6 AM local time)."""
    now_local = now_local or datetime.now(ZoneInfo(settings.timezone))
    h = now_local.hour
    start_h, end_h = settings.night_start_hour, settings.night_end_hour
    return (h >= start_h or h < end_h) if start_h > end_h else (start_h <= h < end_h)


def _should_poll_cloud(has_cached_data: bool) -> bool:
    """Skip background refreshes during Night Mode or when nobody can see a dashboard."""
    if not has_cached_data:
        return True
    if _is_night_quiet_hours():
        return False
    if not ws_manager.has_clients():
        return False
    return True


GATE_RECHECK_SECONDS = 30


def _poll_delay(polled: bool, interval: int) -> int:
    """After a skipped poll, recheck soon so data refreshes when a dashboard connects or Night Mode ends."""
    return interval if polled else min(GATE_RECHECK_SECONDS, interval)


async def _calendar_loop() -> None:
    while True:
        polled = True
        try:
            cached = calendar_service.get_cached() or {}
            has_cache = bool(cached.get("synced_at_utc")) and not cached.get("demo_mode")
            polled = _should_poll_cloud(has_cache)
            if polled:
                data = await calendar_service.refresh()
                await ws_manager.broadcast({"type": "calendar_update", "data": data})
        except Exception as exc:
            logger.warning("Calendar loop error: %s", safe_error(exc))
        await asyncio.sleep(_poll_delay(polled, settings.calendar_refresh_seconds))


async def _weather_loop() -> None:
    while True:
        polled = True
        try:
            has_cache = bool((weather_service.get_cached() or {}).get("synced_at_utc"))
            polled = _should_poll_cloud(has_cache)
            if polled:
                data = await weather_service.refresh()
                await ws_manager.broadcast({"type": "weather_update", "data": data})
        except Exception as exc:
            logger.warning("Weather loop error: %s", safe_error(exc))
        await asyncio.sleep(_poll_delay(polled, settings.weather_refresh_seconds))


# The device loops below read once after a start, so there is something to show, and from then on only for a lit
# dashboard: a device that never answered must not be asked all night.

async def _winix_loop() -> None:
    tried = False
    while True:
        polled = True
        try:
            has_cache = bool((winix_service.get_cached() or {}).get("synced_at_utc"))
            polled = _should_poll_cloud(tried or has_cache)
            if polled:
                tried = True
                data = await winix_service.refresh()
                await ws_manager.broadcast({"type": "winix_update", "data": data})
        except Exception as exc:
            logger.warning("Winix loop error: %s", safe_error(exc))
        await asyncio.sleep(_poll_delay(polled, settings.winix_refresh_seconds))


async def _dyson_loop() -> None:
    tried = False
    while True:
        polled = _should_poll_cloud(tried)
        try:
            if polled:
                tried = True
                data = await dyson_service.refresh()
                await ws_manager.broadcast({"type": "dyson_update", "data": data})
        except Exception as exc:
            logger.warning("Dyson loop error: %s", safe_error(exc))
        await asyncio.sleep(_poll_delay(polled, settings.dyson_refresh_seconds))


async def _shark_loop() -> None:
    tried = False
    while shark_service.is_configured():
        polled = _should_poll_cloud(tried)
        try:
            if polled:
                tried = True
                data = await shark_service.refresh()
                await ws_manager.broadcast({"type": "shark_update", "data": data})
        except Exception as exc:
            logger.warning("Shark loop error: %s", safe_error(exc))
        await asyncio.sleep(_poll_delay(polled, settings.shark_refresh_seconds))


async def _lennox_loop() -> None:
    tried = False
    while True:
        polled = retry_soon = False
        try:
            data = lennox_service.get_cached()
            if data["configured"] and _should_poll_cloud(tried):
                first, polled, tried = not tried, True, True
                known = bool(lennox_service.mac)
                data = await lennox_service.refresh()
                # Right after a start the internet may not answer yet: try once more soon, but never repeat a refused login
                retry_soon = first and bool(data.get("error")) and not data.get("login_rejected")
                await ws_manager.broadcast({"type": "lennox_update", "data": data})
                if lennox_service.mac and not known and devices_service.is_configured():
                    # The device list was read before Lennox answered, so add the thermostat now
                    await ws_manager.broadcast({"type": "devices_update", "data": await devices_service.refresh()})
        except Exception as exc:
            logger.warning("Lennox loop error: %s", safe_error(exc))
        await asyncio.sleep(_poll_delay(polled and not retry_soon, settings.lennox_refresh_seconds))  # also picks up a new login soon


async def _devices_loop() -> None:
    tried = False
    while devices_service.is_configured():
        polled = True
        try:
            polled = _should_poll_cloud(tried)
            if polled:
                tried = True
                data = await devices_service.refresh()
                await ws_manager.broadcast({"type": "devices_update", "data": data})
        except Exception as exc:
            logger.warning("Devices loop error: %s", safe_error(exc))
        await asyncio.sleep(_poll_delay(polled, settings.devices_refresh_seconds))


async def _plug_loop() -> None:
    """Recheck the plug's real state, since it can also be switched outside the hub (app, button, schedule)."""
    tried = False
    while True:
        polled = True
        try:
            plug = wyze_service.get_cached()
            # Skip after an auth failure: repeating rejected logins could lock the Wyze account
            if plug["configured"] and not plug["auth_expired"]:
                polled = _should_poll_cloud(tried or plug["is_on"] is not None)
            if polled and plug["configured"] and not plug["auth_expired"]:
                tried = True
                data = await wyze_service.refresh()
                await ws_manager.broadcast({"type": "plug_update", "data": data})
        except Exception as exc:
            logger.warning("Plug loop error: %s", safe_error(exc))
        await asyncio.sleep(_poll_delay(polled, settings.wyze_refresh_seconds))


async def _stocks_loop() -> None:
    shown_state = None
    while True:
        polled = False
        recheck_soon = False
        try:
            data = stocks_service.get_cached() or {}
            want_refresh = stocks_service.needs_refresh()
            can_poll = _should_poll_cloud(bool(data.get("synced_at_utc")))
            polled = can_poll and want_refresh
            recheck_soon = want_refresh and not can_poll
            if polled:
                data = await stocks_service.refresh()
            # Without a fetch, still tell dashboards when the label changes (e.g. After Hours -> Closed)
            if polled or data.get("market_state") != shown_state:
                shown_state = data.get("market_state")
                await ws_manager.broadcast({"type": "stocks_update", "data": data})
        except Exception as exc:
            logger.warning("Stocks loop error: %s", safe_error(exc))
        await asyncio.sleep(_poll_delay(not recheck_soon, settings.stocks_refresh_seconds))


async def _commute_loop() -> None:
    """Seed commute routes on cold boot or after an address edit; ongoing updates happen on-demand when viewing Around."""
    try:
        cached_routes = commute_service.get_cached().get("routes") or []
        if not cached_routes or commute_service.addresses_changed():
            data = await commute_service.refresh(force_live=False, source="auto")
            await ws_manager.broadcast({"type": "commute_update", "data": data})
    except Exception as exc:
        logger.warning("Commute seed error: %s", safe_error(exc))


async def _maintenance_loop() -> None:
    """Broadcast stale transitions every 60s & run nightly 02:30 compressed SQLite backup."""
    last_status: Optional[str] = None
    last_backup_day: Optional[str] = None
    last_day: Optional[str] = None
    tz = ZoneInfo(settings.timezone)

    while True:
        try:
            state = await asyncio.to_thread(db.get_latest_pond_state, settings.pond_stale_minutes)
            cur_status = state["effective_status"]
            if last_status is not None and cur_status != last_status:
                await ws_manager.broadcast({"type": "pond_update", "data": state})
            last_status = cur_status

            now_local = datetime.now(tz)
            today_key = now_local.date().isoformat()
            if last_day is not None and today_key != last_day:
                # Finished to-dos drop off the board and the routine chart starts fresh at midnight
                await ws_manager.broadcast({"type": "todo_update", "data": await asyncio.to_thread(todo_service.get_all)})
                await ws_manager.broadcast({"type": "routine_update", "data": await asyncio.to_thread(routine_service.get_today)})
            last_day = today_key
            if now_local.hour == 2 and now_local.minute >= 30 and last_backup_day != today_key:
                path = await asyncio.to_thread(db.backup_database, settings.backup_dir)
                logger.info("Nightly SQLite backup written to %s", path)
                last_backup_day = today_key
        except Exception as exc:
            logger.warning("Maintenance loop error: %s", safe_error(exc))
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
        asyncio.create_task(_shark_loop()),
        asyncio.create_task(_lennox_loop()),
        asyncio.create_task(_plug_loop()),
        asyncio.create_task(_devices_loop()),
        asyncio.create_task(_stocks_loop()),
        asyncio.create_task(_commute_loop()),
        asyncio.create_task(_maintenance_loop()),
    ]
    yield
    for t in tasks:
        t.cancel()
    mqtt_worker.stop()


app = FastAPI(title=settings.hub_name, lifespan=lifespan)


CSP_POLICY = (
    "default-src 'self'; "
    "script-src 'self'; "
    "style-src 'self' 'unsafe-inline'; "
    "img-src 'self' data:; "
    "frame-src https://embed.windy.com; "
    "connect-src 'self' ws: wss:; "
    "object-src 'none'; "
    "base-uri 'self'; "
    "frame-ancestors 'self'"
)
ALLOWED_LOGO_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg"}


@app.middleware("http")
async def _no_cache_static(request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("Referrer-Policy", "no-referrer")
    response.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
    response.headers.setdefault("Content-Security-Policy", CSP_POLICY)
    response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()")
    path = request.url.path
    if path.startswith("/static/vendor/") and response.status_code in (200, 304):
        # Third-party files live in versioned folders, so an iPad only ever downloads each one once
        response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
    elif path == "/" or path.startswith("/static/"):
        response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
        response.headers["Pragma"] = "no-cache"
    return response


app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


@app.get("/config-logos/{filename}", include_in_schema=False)
async def config_logo(filename: str):
    from fastapi import HTTPException

    safe_name = Path(filename).name
    logos_root = Path(settings.logos_dir).resolve()
    target = (logos_root / safe_name).resolve()
    if (
        not safe_name
        or safe_name != filename
        or target.suffix.lower() not in ALLOWED_LOGO_EXTS
        or not target.is_relative_to(logos_root)
        or not target.is_file()
    ):
        raise HTTPException(status_code=404, detail="Logo not found")
    return FileResponse(target)


@app.get("/", include_in_schema=False)
async def index() -> FileResponse:
    return FileResponse(STATIC_DIR / "index.html")


@app.get("/todo", include_in_schema=False)
async def todo_page() -> FileResponse:
    return FileResponse(STATIC_DIR / "todo.html", headers={"Cache-Control": "no-store"})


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


class TodoCreate(BaseModel):
    owner: str
    title: str


class TodoUpdate(BaseModel):
    done: bool


class PickupUpdate(BaseModel):
    done: bool


class RoutineUpdate(BaseModel):
    done: bool
    pin: str = ""


async def _change_todos(action, *args) -> Any:
    """Run a change, tell every dashboard, and answer with result/message like the plug does."""
    try:
        message = await asyncio.to_thread(action, *args)
    except TodoError as exc:
        return JSONResponse({"result": "failed", "message": str(exc)}, status_code=422)
    todos = await asyncio.to_thread(todo_service.get_all)
    await ws_manager.broadcast({"type": "todo_update", "data": todos})
    return {"result": "ok", "message": message, "todos": todos}


@app.get("/api/todos")
async def api_todos() -> Dict[str, Any]:
    return await asyncio.to_thread(todo_service.get_all)


@app.post("/api/todos")
async def api_todos_add(req: TodoCreate) -> Any:
    return await _change_todos(todo_service.add, req.owner, req.title)


@app.patch("/api/todos/{todo_id}")
async def api_todos_update(todo_id: int, req: TodoUpdate) -> Any:
    return await _change_todos(todo_service.set_done, todo_id, req.done)


@app.delete("/api/todos/{todo_id}")
async def api_todos_delete(todo_id: int) -> Any:
    return await _change_todos(todo_service.delete, todo_id)


@app.get("/api/routine")
async def api_routine() -> Dict[str, Any]:
    return await asyncio.to_thread(routine_service.get_today)


@app.patch("/api/routine/{step}")
async def api_routine_update(step: str, req: RoutineUpdate) -> Any:
    if not req.done:
        refusal = await asyncio.to_thread(routine_service.undo_refusal, step, req.pin)
        if refusal:
            return JSONResponse({"result": refusal}, status_code=429 if refusal == "wait" else 403)
    if not await asyncio.to_thread(routine_service.set_done, step, req.done):
        return JSONResponse({"result": "failed", "message": "Unknown step"}, status_code=404)
    data = await asyncio.to_thread(routine_service.get_today)
    await ws_manager.broadcast({"type": "routine_update", "data": data})
    return {"result": "ok", "routine": data}


@app.get("/api/pickup")
async def api_pickup() -> Dict[str, Any]:
    return await asyncio.to_thread(pickup_service.get_state)


@app.patch("/api/pickup/{day}")
async def api_pickup_update(day: str, req: PickupUpdate) -> Any:
    if not await asyncio.to_thread(pickup_service.set_done, day, req.done):
        return JSONResponse({"result": "failed", "message": "Not an upcoming day"}, status_code=404)
    data = await asyncio.to_thread(pickup_service.get_state)
    await ws_manager.broadcast({"type": "pickup_update", "data": data})
    return {"result": "ok", "pickup": data}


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
    data = await winix_service.refresh(rediscover=True)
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


@app.get("/api/shark")
async def api_shark() -> Dict[str, Any]:
    return shark_service.get_cached()


@app.get("/api/lennox")
async def api_lennox() -> Dict[str, Any]:
    return lennox_service.get_cached()


@app.get("/api/devices")
async def api_devices() -> Dict[str, Any]:
    return devices_service.get_cached()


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
async def api_commute_refresh(source: str = Query(default="manual")) -> Dict[str, Any]:
    if source == "tab":
        data = await commute_service.refresh(force_live=False, source="tab")
    else:
        data = await commute_service.refresh(force_live=True, source="manual")
    await ws_manager.broadcast({"type": "commute_update", "data": data})
    return data


@app.get("/api/plug/status")
async def api_plug_status(refresh: bool = Query(default=False)) -> Dict[str, Any]:
    if refresh:
        data = await wyze_service.refresh()
        await ws_manager.broadcast({"type": "plug_update", "data": data})
        return data
    return wyze_service.get_cached()


@app.get("/api/integrations/health")
async def api_integrations_health() -> Dict[str, Any]:
    return build_integrations_health(
        settings=settings,
        calendar_data=calendar_service.get_cached(),
        weather_data=weather_service.get_cached(),
        stocks_data=stocks_service.get_cached(),
        commute_data=commute_service.get_cached(),
        winix_data=winix_service.get_cached(),
        dyson_data=dyson_service.get_cached(),
        shark_data=shark_service.get_cached(),
        lennox_data=lennox_service.get_cached(),
        wyze_data=wyze_service.get_cached(),
    )


async def _switch_plug(turn_on: bool, battery_pct: Optional[int], source: str, response: Response) -> Dict[str, Any]:
    """Switch the plug; failures get an error status plus `result: "failed"` (Shortcuts ignores the status)."""
    data = await wyze_service.set_power(turn_on, battery_pct=battery_pct, source=source)
    await ws_manager.broadcast({"type": "plug_update", "data": data})
    failed = bool(data["error"])
    if failed:
        response.status_code = 502 if data["configured"] else 503
    target = "ON" if turn_on else "OFF"
    message = f"Plug did not turn {target}: {data['error']}" if failed else f"Plug turned {target}"
    return {**data, "result": "failed" if failed else "ok", "message": message}


@app.post("/api/plug/on")
async def api_plug_on(
    response: Response,
    battery_pct: Optional[int] = Query(default=None, ge=0, le=100),
    source: str = Query(default="shortcut"),
) -> Dict[str, Any]:
    return await _switch_plug(True, battery_pct, source, response)


@app.post("/api/plug/off")
async def api_plug_off(
    response: Response,
    battery_pct: Optional[int] = Query(default=None, ge=0, le=100),
    source: str = Query(default="shortcut"),
) -> Dict[str, Any]:
    return await _switch_plug(False, battery_pct, source, response)


@app.get("/api/pond/state")
async def api_pond_state() -> Dict[str, Any]:
    return db.get_latest_pond_state(settings.pond_stale_minutes)


@app.get("/api/pond/history")
async def api_pond_history(
    hours: int = Query(default=24, ge=1, le=336),
    include_sim: Optional[bool] = Query(default=None),
) -> Dict[str, Any]:
    points = db.get_pond_history(hours=hours, include_sim=include_sim)
    return {"hours": hours, "count": len(points), "points": points}


ALLOWED_SIM_MODES = {"ok", "warn", "critical", "fault", "safe_mode", "offline", "seed24h", "seed7d"}


class SimRequest(BaseModel):
    mode: str = "ok"  # ok | warn | critical | fault | safe_mode | offline | seed24h | seed7d


@app.post("/api/pond/simulate")
async def api_pond_simulate(req: SimRequest) -> Dict[str, Any]:
    from fastapi import HTTPException

    mode = req.mode.lower().strip()
    if mode not in ALLOWED_SIM_MODES:
        raise HTTPException(status_code=400, detail=f"Unsupported simulation mode: {mode}")
    if mode in ("seed24h", "seed7d"):
        hours = 24 if mode == "seed24h" else 168
        step = 15 if mode == "seed24h" else 60
        rows = generate_seed_series(hours=hours, interval_minutes=step)
        _, health = build_sim_payloads(mode="ok")
        await asyncio.to_thread(db.insert_telemetry_batch, rows)
        await asyncio.to_thread(db.insert_health, health)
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
                    "shark": shark_service.get_cached(),
                    "lennox": lennox_service.get_cached(),
                    "devices": devices_service.get_cached(),
                    "stocks": stocks_service.get_cached(),
                    "commute": commute_service.get_cached(),
                    "plug": wyze_service.get_cached(),
                    "todos": await asyncio.to_thread(todo_service.get_all),
                    "routine": await asyncio.to_thread(routine_service.get_today),
                    "pickup": await asyncio.to_thread(pickup_service.get_state),
                    "pond": db.get_latest_pond_state(settings.pond_stale_minutes),
                },
            }
        )
        while True:
            text = await ws.receive_text()
            if text == "ping":
                await ws.send_text("pong")
            elif text in ("screen:off", "screen:on"):
                ws_manager.set_dark(ws, text == "screen:off")
    except WebSocketDisconnect:
        ws_manager.disconnect(ws)
    except Exception:
        ws_manager.disconnect(ws)
