import { state, $, fmtUptime, tickClock, switchTab, setFamilyView, isMemberOpen, setOnlineState } from "./core.js";
import { renderUvTempChart } from "./weather-chart.js";
import { ensureWindyMap, maybeRefreshCommuteOnTab, renderCommute } from "./around.js";
import { renderWeather, renderStocks, renderWatchlistPage, renderCalendar, renderMemberCalendar, refreshPickup, renderPickup, setPickupDone } from "./family.js";
import { renderDyson, renderWinix, renderThermostat, renderPlug, renderPondState, renderAllCharts } from "./ops.js";
import { renderDevices, showOpsSection, toggleHouseLabels, toggleHouseAnimate } from "./devices.js";
import { renderTodos, applyThemes } from "./todo.js";
import { renderRoutine } from "./routine.js";

/* ---------- API Calls ---------- */
const isAwake = () => $("night-overlay").classList.contains("hidden");
let lastHealthAt = 0;
let socket = null;
const IDLE_MS = 5 * 60 * 1000;
let touchedAt = Date.now();

/** Tell the hub whether the black night screen is showing, so it can stop refreshing the devices meanwhile. */
function reportScreen() {
  if (socket && socket.readyState === 1) socket.send(isAwake() ? "screen:on" : "screen:off");
}

async function fetchHealth() {
  lastHealthAt = Date.now();
  try {
    const res = await fetch("/api/health", { cache: "no-store" });
    if (!res.ok) throw new Error("health failed");
    const h = await res.json();
    if (h.boot_id) {
      if (state.bootId && state.bootId !== h.boot_id) {
        window.location.reload();
        return;
      }
      state.bootId = h.boot_id;
    }
    state.health = h;
    if (h.kiosk) state.kiosk = h.kiosk;
    const pi = h.pi || {};
    const temp = pi.cpu_temp_c ?? h.cpu_temp_c;
    $("hub-cpu-temp").textContent = temp != null ? `${temp}°C` : "--°C";
    if ($("hub-cpu-load")) {
      $("hub-cpu-load").textContent = pi.cpu_load_pct != null ? `CPU ${pi.cpu_load_pct}%` : "CPU --%";
    }
    if ($("hub-ram-used")) {
      $("hub-ram-used").textContent = pi.ram_used_pct != null ? `RAM ${pi.ram_used_pct}%` : "RAM --%";
    }
    if ($("hub-uptime")) {
      $("hub-uptime").textContent = pi.host_uptime_s != null ? `Up ${fmtUptime(pi.host_uptime_s)}` : "Up --";
    }
    if ($("hub-disk-used")) {
      $("hub-disk-used").textContent = pi.disk_used_pct != null ? `Disk ${pi.disk_used_pct}%` : "Disk --%";
    }
    if ($("hub-fan-rpm")) {
      $("hub-fan-rpm").textContent = pi.fan_rpm != null ? `Fan ${pi.fan_rpm} RPM` : "Fan --";
    }
    if ($("hub-wifi-rssi")) {
      $("hub-wifi-rssi").textContent =
        pi.wifi_signal_pct != null ? `Wi-Fi ${pi.wifi_signal_pct}%` : "Wi-Fi --%";
    }
    if ($("hub-power-flag")) {
      const pwrEl = $("hub-power-flag");
      if (pi.undervoltage === true) {
        pwrEl.textContent = "LOW VOLT";
        pwrEl.className = "pwr-warn";
      } else if (pi.undervoltage === false) {
        pwrEl.textContent = "PWR OK";
        pwrEl.className = "pwr-ok";
      } else {
        pwrEl.textContent = "PWR --";
        pwrEl.className = "";
      }
    }
    $("health-mqtt").textContent = h.mqtt_connected ? "Connected" : "Local / Offline";
    if (!state.wsConnected) setOnlineState(true);
  } catch {
    setOnlineState(false);
  }
}

async function fetchHistory() {
  try {
    const res = await fetch(`/api/pond/history?hours=${state.historyHours}`, { cache: "no-store" });
    if (!res.ok) return;
    const data = await res.json();
    renderAllCharts(data.points || []);
  } catch {
    /* handled by health check */
  }
}

function renderFamilyTodos(data) {
  renderTodos($("todo-board"), data);
  renderTodos($("member-tasks"), data);
  const member = ((data && data.owners) || []).find((o) => o.princess);
  $("member-tab").classList.toggle("hidden", !member);
  if (!member) return;
  $("member-tab").textContent = member.name;
  $("member-tab").setAttribute("aria-label", `${member.name}'s page`);
  $("member-view").setAttribute("aria-label", `${member.name}'s routines`);
  $("member-tasks").setAttribute("aria-label", `${member.name}'s to-dos`);
  $("member-calendar").setAttribute("aria-label", `${member.name}'s calendar`);
  if (state.memberName !== member.name) {
    state.memberName = member.name;
    renderMemberCalendar();
  }
}

async function initialLoad() {
  await fetchHealth();
  try {
    const [calRes, weatherRes, winixRes, dysonRes, lennoxRes, devicesRes, stocksRes, commuteRes, plugRes, pondRes, todoRes, routineRes, pickupRes] = await Promise.all([
      fetch("/api/calendar"),
      fetch("/api/weather"),
      fetch("/api/winix"),
      fetch("/api/dyson"),
      fetch("/api/lennox"),
      fetch("/api/devices"),
      fetch("/api/stocks"),
      fetch("/api/commute"),
      fetch("/api/plug/status"),
      fetch("/api/pond/state"),
      fetch("/api/todos"),
      fetch("/api/routine"),
      fetch("/api/pickup"),
    ]);
    if (pickupRes.ok) renderPickup(await pickupRes.json());
    if (calRes.ok) renderCalendar(await calRes.json());
    if (weatherRes.ok) renderWeather(await weatherRes.json());
    if (dysonRes.ok) state.dyson = await dysonRes.json();
    if (winixRes.ok) renderWinix(await winixRes.json());
    else if (state.dyson) renderDyson(state.dyson);
    if (lennoxRes.ok) renderThermostat(await lennoxRes.json());
    if (devicesRes.ok) renderDevices(await devicesRes.json());
    if (stocksRes.ok) renderStocks(await stocksRes.json());
    if (commuteRes.ok) renderCommute(await commuteRes.json());
    if (plugRes.ok) renderPlug(await plugRes.json());
    if (pondRes.ok) renderPondState(await pondRes.json());
    if (todoRes.ok) renderFamilyTodos(await todoRes.json());
    if (routineRes.ok) renderRoutine($("member-view"), await routineRes.json());
  } catch {
    setOnlineState(false);
  }
  fetchHistory();
}

/* ---------- WebSocket with Exponential Backoff ---------- */
let wsRetryMs = 1000;
function connectWebSocket() {
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
  socket = ws;

  ws.onopen = () => {
    wsRetryMs = 1000;
    setOnlineState(true);
    reportScreen();
    fetchHealth();
  };

  ws.onmessage = (evt) => {
    if (evt.data === "pong") return;
    try {
      const msg = JSON.parse(evt.data);
      if (msg.type === "snapshot" && msg.data) {
        renderPickup(msg.data.pickup);
        renderCalendar(msg.data.calendar);
        renderWeather(msg.data.weather);
        if (msg.data.dyson) state.dyson = msg.data.dyson;
        renderWinix(msg.data.winix);
        renderThermostat(msg.data.lennox);
        renderDevices(msg.data.devices);
        renderStocks(msg.data.stocks);
        renderCommute(msg.data.commute);
        renderPlug(msg.data.plug);
        renderPondState(msg.data.pond);
        renderFamilyTodos(msg.data.todos);
        renderRoutine($("member-view"), msg.data.routine);
      } else if (msg.type === "calendar_update") {
        renderCalendar(msg.data);
      } else if (msg.type === "pickup_update") {
        renderPickup(msg.data);
      } else if (msg.type === "weather_update") {
        renderWeather(msg.data);
      } else if (msg.type === "winix_update") {
        renderWinix(msg.data);
      } else if (msg.type === "dyson_update") {
        renderDyson(msg.data);
      } else if (msg.type === "devices_update") {
        renderDevices(msg.data);
      } else if (msg.type === "lennox_update") {
        renderThermostat(msg.data);
      } else if (msg.type === "stocks_update") {
        renderStocks(msg.data);
      } else if (msg.type === "commute_update") {
        renderCommute(msg.data);
      } else if (msg.type === "routine_update") {
        renderRoutine($("member-view"), msg.data);
      } else if (msg.type === "todo_update") {
        renderFamilyTodos(msg.data);
      } else if (msg.type === "plug_update") {
        renderPlug(msg.data);
      } else if (msg.type === "pond_update") {
        renderPondState(msg.data);
        if (state.activeTab === "robops") fetchHistory();
      }
    } catch {
      /* ignore malformed ws frame */
    }
  };

  let darkPingTick = 0;
  const pingTimer = setInterval(() => {
    if (ws.readyState !== WebSocket.OPEN) return;
    // Behind the black night screen, ping every 75s instead of 25s to cut overnight Wi-Fi radio wakeups
    if (!isAwake() && ++darkPingTick % 3 !== 0) return;
    ws.send("ping");
  }, 25000);

  ws.onclose = () => {
    clearInterval(pingTimer);
    setOnlineState(false);
    setTimeout(connectWebSocket, wsRetryMs);
    wsRetryMs = Math.min(wsRetryMs * 2, 15000);
  };

  ws.onerror = () => ws.close();
}

/* ---------- Event Wiring ---------- */
function setCalMode(mode) {
  state.calMode = mode;
  document.querySelectorAll("[data-calmode]").forEach((b) => b.classList.toggle("active", b.dataset.calmode === mode));
  renderCalendar(state.calendar);
}

/** Home with 3 Days is the lightest page: no map, no 3D, no watchlist turning its page every 8 seconds. */
function returnHome() {
  if (state.activeTab !== "family" || state.familyView !== "home") switchTab("family");
  if (state.calMode !== "3day") setCalMode("3day");
}

function bindEvents() {
  document.querySelectorAll(".tab-btn[data-tab]").forEach((b) => {
    b.addEventListener("click", () => switchTab(b.dataset.tab));
  });

  document.querySelectorAll(".side-btn").forEach((b) => {
    b.addEventListener("click", () => setFamilyView(b.dataset.view));
  });
  $("member-tab").addEventListener("click", () => setFamilyView(isMemberOpen() ? "home" : "routines"));

  if ($("family-pond-glance")) $("family-pond-glance").addEventListener("click", () => { showOpsSection("pond"); switchTab("robops"); });
  document.querySelectorAll("[data-ops]").forEach((b) => {
    b.addEventListener("click", () => {
      showOpsSection(b.dataset.ops);
      if (b.dataset.ops === "pond") fetchHistory(); // the charts need their real size, so draw them once visible
    });
  });

  $("house-names").addEventListener("click", toggleHouseLabels);
  if ($("house-animate")) $("house-animate").addEventListener("click", toggleHouseAnimate);
  ["pointerdown", "pointerup", "keydown"].forEach((type) => window.addEventListener(type, () => { touchedAt = Date.now(); }, true));

  $("btn-winix-refresh").addEventListener("click", async () => {
    try {
      const [wRes, dRes] = await Promise.all([
        fetch("/api/winix/refresh", { method: "POST" }),
        fetch("/api/dyson/refresh", { method: "POST" }),
      ]);
      if (dRes.ok) state.dyson = await dRes.json();
      if (wRes.ok) renderWinix(await wRes.json());
      else if (state.dyson) renderDyson(state.dyson);
    } catch {
      setOnlineState(false);
    }
  });

  if ($("btn-plug-on")) {
    $("btn-plug-on").addEventListener("click", async () => {
      try {
        const res = await fetch("/api/plug/on?source=dashboard", { method: "POST" });
        renderPlug(await res.json()); // failures also carry the plug state and error
      } catch {
        setOnlineState(false);
      }
    });
  }
  if ($("btn-plug-off")) {
    $("btn-plug-off").addEventListener("click", async () => {
      try {
        const res = await fetch("/api/plug/off?source=dashboard", { method: "POST" });
        renderPlug(await res.json()); // failures also carry the plug state and error
      } catch {
        setOnlineState(false);
      }
    });
  }

  if ($("btn-commute-refresh")) {
    $("btn-commute-refresh").addEventListener("click", async () => {
      try {
        const res = await fetch("/api/commute/refresh?source=manual", { method: "POST" });
        if (res.ok) renderCommute(await res.json());
      } catch {
        setOnlineState(false);
      }
    });
  }

  // While actively viewing the Around tab, re-check commute freshness every 15 min (server enforces TTL)
  setInterval(() => {
    if (state.activeTab === "around" && isAwake()) {
      maybeRefreshCommuteOnTab();
    }
  }, 15 * 60 * 1000);

  if ($("btn-windy-play")) {
    $("btn-windy-play").addEventListener("click", () => {
      state.windyPlaying = !state.windyPlaying;
      ensureWindyMap(true);
    });
  }

  document.querySelectorAll("[data-windy]").forEach((b) => {
    b.addEventListener("click", () => {
      state.windyOverlay = b.dataset.windy;
      document.querySelectorAll("[data-windy]").forEach((x) => x.classList.toggle("active", x === b));
      ensureWindyMap(true);
    });
  });

  if ($("btn-stocks-refresh")) {
    $("btn-stocks-refresh").addEventListener("click", async () => {
      try {
        const res = await fetch("/api/stocks/refresh", { method: "POST" });
        if (res.ok) renderStocks(await res.json());
      } catch {
        setOnlineState(false);
      }
    });
  }

  if ($("rail-markets-card")) {
    $("rail-markets-card").addEventListener("click", () => setCalMode("today"));
  }

  document.querySelectorAll("[data-calmode]").forEach((b) => {
    b.addEventListener("click", () => setCalMode(b.dataset.calmode));
  });

  $("btn-cal-refresh").addEventListener("click", async () => {
    try {
      const res = await fetch("/api/calendar/refresh", { method: "POST" });
      if (res.ok) renderCalendar(await res.json());
    } catch {
      setOnlineState(false);
    }
  });

  $("calendar-board").addEventListener("click", (e) => {
    const button = e.target.closest("[data-pickup]");
    if (button) setPickupDone(button.dataset.pickup, Boolean(button.dataset.done));
  });

  document.querySelectorAll("[data-range]").forEach((b) => {
    b.addEventListener("click", () => {
      state.historyHours = Number(b.dataset.range);
      document.querySelectorAll("[data-range]").forEach((x) => x.classList.toggle("active", x === b));
      fetchHistory();
    });
  });

  $("btn-sim-toggle").addEventListener("click", () => {
    $("sim-drawer").classList.toggle("hidden");
  });

  document.querySelectorAll("[data-sim]").forEach((b) => {
    b.addEventListener("click", async () => {
      const mode = b.dataset.sim;
      try {
        if (mode === "clear") {
          const res = await fetch("/api/pond/sim", { method: "DELETE" });
          if (res.ok) {
            const out = await res.json();
            renderPondState(out.state);
            fetchHistory();
          }
        } else {
          const res = await fetch("/api/pond/simulate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ mode }),
          });
          if (res.ok) {
            renderPondState(await res.json());
            fetchHistory();
          }
        }
      } catch {
        setOnlineState(false);
      }
    });
  });

  // Night mode preview button & tap-to-peek wake (15 seconds)
  $("btn-night-preview").addEventListener("click", () => {
    state.nightManual = true;
    state.nightPeekUntil = 0;
    tickClock();
  });

  $("night-overlay").addEventListener("click", () => {
    state.nightManual = false;
    state.nightPeekUntil = Date.now() + 15000;
    tickClock();
    setTimeout(tickClock, 15200);
  });

  // Re-scale dynamic-viewBox Around charts cleanly on window resize or iPad rotation
  let resizeTimer = null;
  window.addEventListener("resize", () => {
    if (state.activeTab !== "around" || !state.weather) return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      renderUvTempChart(state.weather.hourly_uv_temp || [], state.weather, {
        elId: "around-uv-temp-chart",
        summaryId: "around-uv-summary",
        prefix: "sj",
        unit: state.weather.units || "°",
      });
      const sec = state.weather.secondary_city;
      if (sec) {
        renderUvTempChart(sec.hourly_uv_temp || [], sec, {
          elId: "blr-uv-temp-chart",
          summaryId: "blr-uv-summary",
          prefix: "blr",
          unit: sec.units || "°C",
          height: 148,
        });
      }
    }, 150);
  });
}

/* ---------- Boot ---------- */
bindEvents();
tickClock();
// Align clock updates to the top of each minute (instead of waking every 1s)
const msToNextMinute = (60 - new Date().getSeconds()) * 1000 + 50;
setTimeout(() => {
  tickClock();
  setInterval(tickClock, 60000);
}, msToNextMinute);
setInterval(() => {
  if (isAwake()) refreshPickup();
  if (isAwake()) ["todo-board", "member-tasks"].forEach((id) => applyThemes($(id)));
  // Every minute while awake, every 10 min behind the black night screen
  if (isAwake() || Date.now() - lastHealthAt >= 10 * 60 * 1000) fetchHealth();
  // Also behind the black screen, so the morning starts on Home
  if (Date.now() - touchedAt >= IDLE_MS) returnHome();
}, 60000);
setInterval(() => {
  // Never load the map behind the black night screen; tickClock() restores it in the morning
  if (state.activeTab === "around" && isAwake()) ensureWindyMap(false);
}, 60 * 60 * 1000); // checks hourly; only actually reloads Windy once every 6 hours
setInterval(() => {
  const visible = isAwake() && state.activeTab === "family" && state.familyView === "home" && state.calMode === "today";
  if (visible && state.stocks && (state.stocks.watchlist || []).length > 3) {
    state.stocksPage += 1;
    renderWatchlistPage();
  }
}, 8000);
initialLoad();
connectWebSocket();

export { reportScreen, fetchHistory };
