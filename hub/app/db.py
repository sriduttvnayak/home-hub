from __future__ import annotations

import gzip
import json
import sqlite3
import threading
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, Iterator, List, Optional


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _parse_iso(ts: Optional[str]) -> Optional[datetime]:
    if not ts:
        return None
    try:
        cleaned = ts.replace("Z", "+00:00")
        dt = datetime.fromisoformat(cleaned)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except Exception:
        return None


class HubDatabase:
    """SQLite (WAL mode) persistence layer for Pond telemetry & device health."""

    def __init__(self, db_path: str) -> None:
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()
        self._init_db()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.db_path), timeout=10.0, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA synchronous=NORMAL;")
        conn.execute("PRAGMA busy_timeout=5000;")
        conn.execute("PRAGMA foreign_keys=ON;")
        return conn

    @contextmanager
    def session(self) -> Iterator[sqlite3.Connection]:
        """A locked connection that commits on success and rolls back on error."""
        with self._lock:
            conn = self._connect()
            try:
                with conn:
                    yield conn
            finally:
                conn.close()

    def _init_db(self) -> None:
        with self._lock:
            conn = self._connect()
            try:
                conn.execute("PRAGMA journal_mode=WAL;")
                conn.executescript(
                    """
                    CREATE TABLE IF NOT EXISTS pond_telemetry (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        ts_utc TEXT NOT NULL,
                        received_utc TEXT NOT NULL,
                        device_id TEXT NOT NULL,
                        sim_mode INTEGER NOT NULL DEFAULT 0,
                        ph REAL,
                        tds_ppm REAL,
                        turbidity_ntu REAL,
                        water_temp_c REAL,
                        alert_state TEXT NOT NULL DEFAULT 'OK',
                        sensor_fault_flags_json TEXT NOT NULL DEFAULT '[]',
                        raw_json TEXT NOT NULL
                    );

                    CREATE INDEX IF NOT EXISTS idx_pond_telemetry_ts
                        ON pond_telemetry (ts_utc DESC);
                    CREATE INDEX IF NOT EXISTS idx_pond_telemetry_sim_ts
                        ON pond_telemetry (sim_mode, ts_utc DESC);

                    CREATE TABLE IF NOT EXISTS pond_health (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        ts_utc TEXT NOT NULL,
                        received_utc TEXT NOT NULL,
                        device_id TEXT NOT NULL,
                        sim_mode INTEGER NOT NULL DEFAULT 0,
                        status TEXT NOT NULL,
                        uptime_s INTEGER,
                        rssi_dbm INTEGER,
                        reset_reason TEXT,
                        crash_count INTEGER DEFAULT 0,
                        raw_json TEXT NOT NULL
                    );

                    CREATE INDEX IF NOT EXISTS idx_pond_health_ts
                        ON pond_health (ts_utc DESC);
                    """
                )
                conn.commit()
            finally:
                conn.close()

    def insert_telemetry(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        received = _utc_now_iso()
        ts_utc = str(payload.get("ts_utc") or received)
        device_id = str(payload.get("device_id") or "pond-esp32-01")
        sim_mode = 1 if payload.get("sim_mode") else 0
        metrics = payload.get("metrics") or {}
        alert_state = str(payload.get("alert_state") or "OK").upper()
        fault_flags = payload.get("sensor_fault_flags") or []
        if not isinstance(fault_flags, list):
            fault_flags = [str(fault_flags)]

        with self._lock:
            conn = self._connect()
            try:
                conn.execute(
                    """
                    INSERT INTO pond_telemetry (
                        ts_utc, received_utc, device_id, sim_mode,
                        ph, tds_ppm, turbidity_ntu, water_temp_c,
                        alert_state, sensor_fault_flags_json, raw_json
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        ts_utc,
                        received,
                        device_id,
                        sim_mode,
                        metrics.get("ph"),
                        metrics.get("tds_ppm"),
                        metrics.get("turbidity_ntu"),
                        metrics.get("water_temp_c"),
                        alert_state,
                        json.dumps(fault_flags),
                        json.dumps(payload),
                    ),
                )
                conn.commit()
            finally:
                conn.close()

        return {
            "ts_utc": ts_utc,
            "received_utc": received,
            "device_id": device_id,
            "sim_mode": bool(sim_mode),
            "metrics": {
                "ph": metrics.get("ph"),
                "tds_ppm": metrics.get("tds_ppm"),
                "turbidity_ntu": metrics.get("turbidity_ntu"),
                "water_temp_c": metrics.get("water_temp_c"),
            },
            "alert_state": alert_state,
            "sensor_fault_flags": fault_flags,
        }

    def insert_telemetry_batch(self, payloads: List[Dict[str, Any]]) -> int:
        """Insert multiple telemetry rows in a single transaction."""
        if not payloads:
            return 0
        received = _utc_now_iso()
        rows = []
        for payload in payloads:
            ts_utc = str(payload.get("ts_utc") or received)
            device_id = str(payload.get("device_id") or "pond-esp32-01")
            sim_mode = 1 if payload.get("sim_mode") else 0
            metrics = payload.get("metrics") or {}
            alert_state = str(payload.get("alert_state") or "OK").upper()
            fault_flags = payload.get("sensor_fault_flags") or []
            if not isinstance(fault_flags, list):
                fault_flags = [str(fault_flags)]
            rows.append(
                (
                    ts_utc,
                    received,
                    device_id,
                    sim_mode,
                    metrics.get("ph"),
                    metrics.get("tds_ppm"),
                    metrics.get("turbidity_ntu"),
                    metrics.get("water_temp_c"),
                    alert_state,
                    json.dumps(fault_flags),
                    json.dumps(payload),
                )
            )
        with self._lock:
            conn = self._connect()
            try:
                conn.executemany(
                    """
                    INSERT INTO pond_telemetry (
                        ts_utc, received_utc, device_id, sim_mode,
                        ph, tds_ppm, turbidity_ntu, water_temp_c,
                        alert_state, sensor_fault_flags_json, raw_json
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    rows,
                )
                conn.commit()
            finally:
                conn.close()
        return len(rows)

    def insert_health(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        received = _utc_now_iso()
        ts_utc = str(payload.get("ts_utc") or received)
        device_id = str(payload.get("device_id") or "pond-esp32-01")
        sim_mode = 1 if payload.get("sim_mode") else 0
        status = str(payload.get("status") or "online").lower()
        uptime_s = payload.get("uptime_s")
        rssi_dbm = payload.get("rssi_dbm")
        reset_reason = payload.get("reset_reason")
        crash_count = payload.get("crash_count", 0)

        with self._lock:
            conn = self._connect()
            try:
                conn.execute(
                    """
                    INSERT INTO pond_health (
                        ts_utc, received_utc, device_id, sim_mode,
                        status, uptime_s, rssi_dbm, reset_reason, crash_count, raw_json
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        ts_utc,
                        received,
                        device_id,
                        sim_mode,
                        status,
                        uptime_s,
                        rssi_dbm,
                        reset_reason,
                        crash_count,
                        json.dumps(payload),
                    ),
                )
                conn.commit()
            finally:
                conn.close()

        return {
            "ts_utc": ts_utc,
            "received_utc": received,
            "device_id": device_id,
            "sim_mode": bool(sim_mode),
            "status": status,
            "uptime_s": uptime_s,
            "rssi_dbm": rssi_dbm,
            "reset_reason": reset_reason,
            "crash_count": crash_count,
        }

    @staticmethod
    def _sim_filter(conn: sqlite3.Connection) -> str:
        """Hide SIM rows while real hardware has reported within the last 7 days."""
        cutoff = (datetime.now(timezone.utc) - timedelta(days=7)).strftime("%Y-%m-%dT%H:%M:%SZ")
        has_real = conn.execute(
            """
            SELECT EXISTS (SELECT 1 FROM pond_telemetry WHERE sim_mode = 0 AND received_utc >= ?)
                OR EXISTS (SELECT 1 FROM pond_health WHERE sim_mode = 0 AND received_utc >= ?)
            """,
            (cutoff, cutoff),
        ).fetchone()[0]
        return "sim_mode = 0" if has_real else "1 = 1"

    def get_latest_pond_state(self, stale_minutes: int = 30) -> Dict[str, Any]:
        now = datetime.now(timezone.utc)
        cutoff_24h = (now - timedelta(hours=24)).strftime("%Y-%m-%dT%H:%M:%SZ")

        with self._lock:
            conn = self._connect()
            try:
                # Prefer real hardware data if present within last 7 days; otherwise fall back to latest (including SIM)
                rows = self._sim_filter(conn)
                t_row = conn.execute(
                    f"SELECT * FROM pond_telemetry WHERE {rows} ORDER BY ts_utc DESC, id DESC LIMIT 1"
                ).fetchone()
                # Arrival order, not ts_utc: an MQTT last-will ("offline") carries its connect-time timestamp
                h_row = conn.execute(
                    f"SELECT * FROM pond_health WHERE {rows} ORDER BY id DESC LIMIT 1"
                ).fetchone()
                count_24h = conn.execute(
                    f"SELECT COUNT(*) AS c FROM pond_telemetry WHERE ts_utc >= ? AND {rows}",
                    (cutoff_24h,),
                ).fetchone()["c"]
                sim_count = conn.execute(
                    "SELECT COUNT(*) AS c FROM pond_telemetry WHERE sim_mode = 1"
                ).fetchone()["c"]
            finally:
                conn.close()

        telemetry: Optional[Dict[str, Any]] = None
        if t_row:
            faults = json.loads(t_row["sensor_fault_flags_json"] or "[]")
            telemetry = {
                "ts_utc": t_row["ts_utc"],
                "received_utc": t_row["received_utc"],
                "device_id": t_row["device_id"],
                "sim_mode": bool(t_row["sim_mode"]),
                "metrics": {
                    "ph": t_row["ph"],
                    "tds_ppm": t_row["tds_ppm"],
                    "turbidity_ntu": t_row["turbidity_ntu"],
                    "water_temp_c": t_row["water_temp_c"],
                },
                "alert_state": t_row["alert_state"],
                "sensor_fault_flags": faults,
            }

        health: Optional[Dict[str, Any]] = None
        if h_row:
            health = {
                "ts_utc": h_row["ts_utc"],
                "received_utc": h_row["received_utc"],
                "device_id": h_row["device_id"],
                "sim_mode": bool(h_row["sim_mode"]),
                "status": h_row["status"],
                "uptime_s": h_row["uptime_s"],
                "rssi_dbm": h_row["rssi_dbm"],
                "reset_reason": h_row["reset_reason"],
                "crash_count": h_row["crash_count"],
            }

        # Derive effective RobOps status per PRD-01
        latest_ts = None
        for candidate in (
            health["ts_utc"] if health else None,
            telemetry["ts_utc"] if telemetry else None,
        ):
            parsed = _parse_iso(candidate)
            if parsed and (latest_ts is None or parsed > latest_ts):
                latest_ts = parsed

        age_s: Optional[int] = int((now - latest_ts).total_seconds()) if latest_ts else None
        is_stale = age_s is not None and age_s > (stale_minutes * 60)

        if not telemetry and not health:
            effective_status = "no_data"
        elif health and health["status"] == "offline":
            effective_status = "offline"
        elif health and health["status"] == "safe_mode":
            effective_status = "safe_mode"
        elif is_stale:
            effective_status = "stale"
        else:
            effective_status = "online"

        # Fault separation per PRD-01: hardware faults trigger Maintenance, not false water alarm
        faults = telemetry["sensor_fault_flags"] if telemetry else []
        has_hardware_fault = len(faults) > 0
        sim_mode = bool(
            (telemetry and telemetry["sim_mode"]) or (health and health["sim_mode"])
        )

        # Expected 5-min samples in 24h = 288
        delivery_pct_24h = round(min(100.0, (count_24h / 288.0) * 100.0), 1) if count_24h else 0.0

        return {
            "effective_status": effective_status,
            "has_hardware_fault": has_hardware_fault,
            "sim_mode": sim_mode,
            "age_seconds": age_s,
            "stale_threshold_minutes": stale_minutes,
            "samples_24h": count_24h,
            "delivery_pct_24h": delivery_pct_24h,
            "has_sim_rows": sim_count > 0,
            "telemetry": telemetry,
            "health": health,
        }

    def get_pond_history(self, hours: int = 24, include_sim: Optional[bool] = None) -> List[Dict[str, Any]]:
        """Return chart points; by default SIM rows are hidden once real hardware is reporting."""
        hours = max(1, min(hours, 24 * 14))
        cutoff = (datetime.now(timezone.utc) - timedelta(hours=hours)).strftime(
            "%Y-%m-%dT%H:%M:%SZ"
        )
        with self._lock:
            conn = self._connect()
            try:
                if include_sim is None:
                    include_sim = self._sim_filter(conn) == "1 = 1"
                if include_sim:
                    rows = conn.execute(
                        """
                        SELECT ts_utc, sim_mode, ph, tds_ppm, turbidity_ntu, water_temp_c, alert_state
                        FROM pond_telemetry
                        WHERE ts_utc >= ?
                        ORDER BY ts_utc ASC
                        """,
                        (cutoff,),
                    ).fetchall()
                else:
                    rows = conn.execute(
                        """
                        SELECT ts_utc, sim_mode, ph, tds_ppm, turbidity_ntu, water_temp_c, alert_state
                        FROM pond_telemetry
                        WHERE ts_utc >= ? AND sim_mode = 0
                        ORDER BY ts_utc ASC
                        """,
                        (cutoff,),
                    ).fetchall()
            finally:
                conn.close()

        points = [
            {
                "ts_utc": r["ts_utc"],
                "sim_mode": bool(r["sim_mode"]),
                "ph": r["ph"],
                "tds_ppm": r["tds_ppm"],
                "turbidity_ntu": r["turbidity_ntu"],
                "water_temp_c": r["water_temp_c"],
                "alert_state": r["alert_state"],
            }
            for r in rows
        ]

        # Downsample cleanly if > 240 points (keeps 7d SVG charts silky smooth on iPad)
        max_pts = 240
        if len(points) > max_pts:
            step = len(points) / max_pts
            points = [points[int(i * step)] for i in range(max_pts)]
        return points

    def clear_sim_data(self) -> Dict[str, int]:
        with self._lock:
            conn = self._connect()
            try:
                t_del = conn.execute("DELETE FROM pond_telemetry WHERE sim_mode = 1").rowcount
                h_del = conn.execute("DELETE FROM pond_health WHERE sim_mode = 1").rowcount
                conn.commit()
            finally:
                conn.close()
        return {"deleted_telemetry": t_del, "deleted_health": h_del}

    def backup_database(self, backup_dir: str, keep_days: int = 14) -> Path:
        bdir = Path(backup_dir)
        bdir.mkdir(parents=True, exist_ok=True)
        stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
        raw_tmp = bdir / f"hub-{stamp}.db"
        gz_path = bdir / f"hub-{stamp}.db.gz"

        with self._lock:
            src = self._connect()
            dst = sqlite3.connect(str(raw_tmp))
            try:
                src.backup(dst)
            finally:
                dst.close()
                src.close()

        try:
            with raw_tmp.open("rb") as f_in, gzip.open(gz_path, "wb", compresslevel=6) as f_out:
                f_out.writelines(f_in)
        except Exception:
            gz_path.unlink(missing_ok=True)
            raise
        finally:
            raw_tmp.unlink(missing_ok=True)

        # Prune backups older than keep_days
        cutoff = datetime.now(timezone.utc) - timedelta(days=keep_days)
        for old in bdir.glob("hub-*.db.gz"):
            try:
                mtime = datetime.fromtimestamp(old.stat().st_mtime, tz=timezone.utc)
                if mtime < cutoff:
                    old.unlink(missing_ok=True)
            except Exception:
                pass
        return gz_path
