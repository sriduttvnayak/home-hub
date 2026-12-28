from __future__ import annotations

import asyncio
import json
import logging
from typing import Any, Callable, Coroutine, Dict, Optional

import paho.mqtt.client as mqtt

from .config import Settings
from .db import HubDatabase

logger = logging.getLogger("hub.mqtt")

TOPIC_TELEMETRY = "pond/telemetry"
TOPIC_HEALTH = "pond/health"


class MQTTWorker:
    """Background Eclipse Mosquitto subscriber implementing PRD-01 Pond schemas."""

    def __init__(
        self,
        settings: Settings,
        db: HubDatabase,
        on_update: Callable[[Dict[str, Any]], Coroutine[Any, Any, None]],
    ) -> None:
        self.settings = settings
        self.db = db
        self.on_update = on_update
        self._loop: Optional[asyncio.AbstractEventLoop] = None
        self._client: Optional[mqtt.Client] = None
        self.connected: bool = False
        self.last_error: Optional[str] = None

    def start(self, loop: asyncio.AbstractEventLoop) -> None:
        if not self.settings.mqtt_enabled:
            logger.info("MQTT disabled via configuration.")
            return
        self._loop = loop
        client = mqtt.Client(
            callback_api_version=mqtt.CallbackAPIVersion.VERSION2,
            client_id="home-robotics-hub-ingestor",
            clean_session=True,
        )
        if self.settings.mqtt_username:
            client.username_pw_set(self.settings.mqtt_username, self.settings.mqtt_password)

        client.on_connect = self._on_connect
        client.on_disconnect = self._on_disconnect
        client.on_message = self._on_message
        client.reconnect_delay_set(min_delay=1, max_delay=30)

        try:
            client.connect_async(self.settings.mqtt_host, self.settings.mqtt_port, keepalive=60)
            client.loop_start()
            self._client = client
            logger.info(
                "MQTT worker connecting to %s:%s",
                self.settings.mqtt_host,
                self.settings.mqtt_port,
            )
        except Exception as exc:
            self.last_error = str(exc)
            logger.warning("MQTT connection setup failed (will continue without broker): %s", exc)

    def stop(self) -> None:
        if self._client:
            try:
                self._client.loop_stop()
                self._client.disconnect()
            except Exception:
                pass
            self._client = None
        self.connected = False

    def publish(self, topic: str, payload: Dict[str, Any], retain: bool = True) -> bool:
        if not self._client or not self.connected:
            return False
        info = self._client.publish(topic, json.dumps(payload), qos=1, retain=retain)
        return info.rc == mqtt.MQTT_ERR_SUCCESS

    def clear_retained(self, topic: str) -> bool:
        if not self._client or not self.connected:
            return False
        info = self._client.publish(topic, b"", qos=1, retain=True)
        return info.rc == mqtt.MQTT_ERR_SUCCESS

    def _on_connect(self, client, userdata, flags, reason_code, properties) -> None:
        if reason_code == 0:
            self.connected = True
            self.last_error = None
            client.subscribe([(TOPIC_TELEMETRY, 1), (TOPIC_HEALTH, 1)])
            logger.info("Connected to MQTT broker; subscribed to pond/telemetry & pond/health")
        else:
            self.connected = False
            self.last_error = f"Connect failed: {reason_code}"
            logger.warning("MQTT connect failed: %s", reason_code)

    def _on_disconnect(self, client, userdata, disconnect_flags, reason_code, properties) -> None:
        self.connected = False
        if reason_code != 0:
            self.last_error = f"Disconnected: {reason_code}"
            logger.warning("Unexpected MQTT disconnect (%s); auto-reconnecting...", reason_code)

    def _on_message(self, client, userdata, msg: mqtt.MQTTMessage) -> None:
        # Empty 0-byte payload is standard MQTT retained-message clear — ignore silently
        if not msg.payload:
            return
        try:
            payload = json.loads(msg.payload.decode("utf-8"))
        except Exception as exc:
            logger.warning("Invalid JSON on %s: %s", msg.topic, exc)
            return
        if not isinstance(payload, dict):
            logger.warning("Ignoring non-object JSON payload on %s (%s)", msg.topic, type(payload).__name__)
            return

        # An exception escaping this callback kills paho's network thread, so drop bad messages here
        try:
            if msg.topic == TOPIC_TELEMETRY:
                self.db.insert_telemetry(payload)
            elif msg.topic == TOPIC_HEALTH:
                self.db.insert_health(payload)
            else:
                return
            state = self.db.get_latest_pond_state(self.settings.pond_stale_minutes)
        except Exception as exc:
            logger.warning("Dropping unusable message on %s: %s: %s", msg.topic, type(exc).__name__, exc)
            return

        if self._loop and self._loop.is_running():
            asyncio.run_coroutine_threadsafe(
                self.on_update({"type": "pond_update", "data": state}),
                self._loop,
            )
