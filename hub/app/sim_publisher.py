from __future__ import annotations

import argparse
import json
import math
import random
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Tuple


def build_sim_payloads(mode: str = "ok", ts: datetime | None = None) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    now = ts or datetime.now(timezone.utc)
    ts_iso = now.strftime("%Y-%m-%dT%H:%M:%SZ")

    # Gentle diurnal water temp & pH variation
    hour_frac = now.hour + now.minute / 60.0
    diurnal = math.sin((hour_frac - 9.0) * math.pi / 12.0)

    ph = round(7.28 + 0.14 * diurnal + random.uniform(-0.03, 0.03), 2)
    tds = round(315 + random.uniform(-8, 8), 1)
    turbidity = round(4.4 + random.uniform(-0.4, 0.5), 1)
    temp_c = round(16.2 + 1.4 * diurnal + random.uniform(-0.15, 0.15), 1)

    alert_state = "OK"
    fault_flags: List[str] = []
    health_status = "online"
    reset_reason = "POWERON"
    crash_count = 0

    if mode == "warn":
        ph = 8.42
        turbidity = 19.5
        alert_state = "WARN"
    elif mode == "critical":
        ph = 5.85
        temp_c = 29.4
        alert_state = "CRITICAL"
    elif mode == "fault":
        # PRD-01 fault separation: hardware fault should NOT trigger false water alarm
        ph = None
        fault_flags = ["ph_probe_open"]
        alert_state = "OK"
    elif mode == "safe_mode":
        health_status = "safe_mode"
        reset_reason = "TASK_WDT"
        crash_count = 3
    elif mode == "offline":
        health_status = "offline"

    telemetry = {
        "ts_utc": ts_iso,
        "device_id": "pond-esp32-01",
        "sim_mode": True,
        "metrics": {
            "ph": ph,
            "tds_ppm": tds,
            "turbidity_ntu": turbidity,
            "water_temp_c": temp_c,
        },
        "alert_state": alert_state,
        "sensor_fault_flags": fault_flags,
    }

    health = {
        "ts_utc": ts_iso,
        "device_id": "pond-esp32-01",
        "sim_mode": True,
        "status": health_status,
        "uptime_s": 86400 + int(hour_frac * 3600),
        "rssi_dbm": random.randint(-66, -58),
        "reset_reason": reset_reason,
        "crash_count": crash_count,
    }
    return telemetry, health


def generate_seed_series(hours: int = 24, interval_minutes: int = 15) -> List[Dict[str, Any]]:
    now = datetime.now(timezone.utc)
    steps = max(2, int((hours * 60) / interval_minutes))
    items: List[Dict[str, Any]] = []
    for i in range(steps, -1, -1):
        ts = now - timedelta(minutes=i * interval_minutes)
        t, _ = build_sim_payloads(mode="ok", ts=ts)
        items.append(t)
    return items


def main() -> None:
    import paho.mqtt.publish as publish

    parser = argparse.ArgumentParser(description="Publish simulated PRD-01 Pond telemetry over MQTT.")
    parser.add_argument("--host", default="localhost", help="MQTT broker host")
    parser.add_argument("--port", type=int, default=1883, help="MQTT broker port")
    parser.add_argument(
        "--mode",
        choices=["ok", "warn", "critical", "fault", "safe_mode", "offline"],
        default="ok",
    )
    args = parser.parse_args()

    telemetry, health = build_sim_payloads(mode=args.mode)
    msgs = [
        {"topic": "pond/telemetry", "payload": json.dumps(telemetry), "qos": 1, "retain": False},
        {"topic": "pond/health", "payload": json.dumps(health), "qos": 1, "retain": False},
    ]
    publish.multiple(msgs, hostname=args.host, port=args.port)
    print(f"Published SIM ({args.mode}) telemetry & health to {args.host}:{args.port}")


if __name__ == "__main__":
    main()
