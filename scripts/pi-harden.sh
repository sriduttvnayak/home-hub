#!/usr/bin/env bash
# Phase 0/1 Raspberry Pi 5 Hardening & Docker Setup
# Run directly on the Pi 5 over SSH: bash scripts/pi-harden.sh
set -euo pipefail

echo "=== 1. System Update ==="
sudo apt-get update && sudo apt-get full-upgrade -y

echo "=== 2. Disable Bluetooth & HDMI PHY to Trim Idle Power ==="
CONFIG_TXT="/boot/firmware/config.txt"
if [ -f "$CONFIG_TXT" ]; then
  if ! grep -q "^dtoverlay=disable-bt" "$CONFIG_TXT"; then
    echo "dtoverlay=disable-bt" | sudo tee -a "$CONFIG_TXT" >/dev/null
    echo "Added dtoverlay=disable-bt to $CONFIG_TXT."
  else
    echo "dtoverlay=disable-bt already present."
  fi

  if grep -q "^dtoverlay=vc4-kms-v3d,nohdmi" "$CONFIG_TXT"; then
    echo "dtoverlay=vc4-kms-v3d,nohdmi already present."
  elif grep -q "^dtoverlay=vc4-kms-v3d" "$CONFIG_TXT"; then
    sudo sed -i 's/^dtoverlay=vc4-kms-v3d.*/dtoverlay=vc4-kms-v3d,nohdmi/' "$CONFIG_TXT"
    echo "Updated dtoverlay=vc4-kms-v3d -> dtoverlay=vc4-kms-v3d,nohdmi in $CONFIG_TXT."
  else
    echo "dtoverlay=vc4-kms-v3d,nohdmi" | sudo tee -a "$CONFIG_TXT" >/dev/null
    echo "Added dtoverlay=vc4-kms-v3d,nohdmi to $CONFIG_TXT."
  fi

  # Disable unused onboard audio & status LEDs
  if grep -q "^dtparam=audio=on" "$CONFIG_TXT"; then
    sudo sed -i 's/^dtparam=audio=on/dtparam=audio=off/' "$CONFIG_TXT"
  elif ! grep -q "^dtparam=audio=off" "$CONFIG_TXT"; then
    echo "dtparam=audio=off" | sudo tee -a "$CONFIG_TXT" >/dev/null
  fi

  for led_param in "dtparam=act_led_trigger=none" "dtparam=pwr_led_trigger=none"; do
    if ! grep -q "^${led_param}$" "$CONFIG_TXT"; then
      echo "$led_param" | sudo tee -a "$CONFIG_TXT" >/dev/null
    fi
  done
fi

echo "=== 3. Disable Wi-Fi Power-Save for 24/7 Stability ==="
if command -v iw >/dev/null 2>&1 && ip link show wlan0 >/dev/null 2>&1; then
  sudo iw dev wlan0 set power_save off || true
fi

# Persist Wi-Fi power_save off across reboots via NetworkManager
NM_CONF="/etc/NetworkManager/conf.d/99-wifi-powersave-off.conf"
if [ -d "/etc/NetworkManager/conf.d" ]; then
  sudo tee "$NM_CONF" >/dev/null <<'EOF'
[connection]
wifi.powersave = 2
EOF
  echo "Persisted NetworkManager wifi.powersave = 2 at $NM_CONF."
fi

echo "=== 4. Install Docker & Docker Compose Plugin (if missing) ==="
if ! command -v docker >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | sh
  sudo usermod -aG docker "$USER"
  echo "Docker installed. Log out and back in (or reboot) so docker group takes effect."
else
  echo "Docker already installed: $(docker --version)"
fi

echo "=== 5. Baseline Thermal & Power Diagnostics ==="
if command -v vcgencmd >/dev/null 2>&1; then
  echo "CPU Temp:   $(vcgencmd measure_temp)"
  echo "Throttled:  $(vcgencmd get_throttled) (0x0 = healthy)"
fi
echo "Uptime:     $(uptime -p)"
echo "Memory:"
free -h
echo "IP Address: $(hostname -I)"
echo ""
echo "Done! Tip: Set a static DHCP reservation for this Pi's MAC address in your router."
