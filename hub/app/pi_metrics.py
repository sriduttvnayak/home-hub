from __future__ import annotations

import os
import shutil
from pathlib import Path
from typing import Any, Dict, Optional


def read_pi_cpu_temp_c() -> Optional[float]:
    thermal = Path("/sys/class/thermal/thermal_zone0/temp")
    if thermal.exists():
        try:
            return round(int(thermal.read_text().strip()) / 1000.0, 1)
        except Exception:
            return None
    return None


def read_pi_metrics() -> Dict[str, Any]:
    """Read live Pi 5 host metrics from /proc & /sys (zero extra dependencies)."""
    metrics: Dict[str, Any] = {
        "cpu_temp_c": read_pi_cpu_temp_c(),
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
