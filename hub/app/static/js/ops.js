import { state, $, fmtTimeShort, fmtRelativeAge, fmtUptime } from "./core.js";

/* ---------- Render Winix Smart Filters ---------- */
function buildFanMeterHtml(d) {
  const isOn = d.power === "on";
  const flow = (d.airflow || "unknown").toLowerCase();
  const levelMap = { sleep: 1, low: 2, medium: 3, high: 4, turbo: 5 };
  const level = isOn ? (levelMap[flow] || 0) : 0;
  const isSleep = isOn && flow === "sleep";

  const fanSvg = isSleep
    ? '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>'
    : '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="2.2"/><path d="M12 10c0-3.5 3-5.5 5-4.5s1 4-2.5 5"/><path d="M14 12c3.5 0 5.5 3 4.5 5s-4 1-5-2.5"/><path d="M12 14c0 3.5-3 5.5-5 4.5s-1-4 2.5-5"/><path d="M10 12c-3.5 0-5.5-3-4.5-5s4-1 5 2.5"/></svg>';

  let iconCls = "fan-icon";
  if (!isOn) iconCls += " is-off";
  else if (isSleep) iconCls += " is-sleep";

  const bars = [1, 2, 3, 4, 5]
    .map((i) => {
      const cls = i <= level ? (isSleep ? "lit-sleep" : "lit") : "";
      return `<span class="speed-bar b${i} ${cls}"></span>`;
    })
    .join("");

  const labelMap = { sleep: "SLP", low: "LO", medium: "ME", high: "HI", turbo: "MAX" };
  const label = !isOn ? "OFF" : (labelMap[flow] || flow.toUpperCase());
  return `
    <div class="fan-meter">
      <span class="${iconCls}">${fanSvg}</span>
      <span class="speed-bars" aria-label="Fan speed ${label}">${bars}</span>
      <span class="speed-label">${label}</span>
    </div>
  `;
}

function buildPlasmaHtml(d) {
  const plasmaOn = d.power === "on" && d.plasma === "on";
  const bolt = '<svg viewBox="0 0 24 24" width="11" height="11" fill="currentColor"><path d="M13 2 4 14h6l-1 8 9-12h-6l1-8z"/></svg>';
  return `<span class="plasma-pill ${plasmaOn ? "is-on" : ""}">${bolt} Plasma ${plasmaOn ? "On" : "Off"}</span>`;
}

function renderDyson(data) {
  if (!data) return;
  state.dyson = data;
  renderWinix(state.winix || { configured: false, devices: [] });
}

function renderWinix(data) {
  if (data) state.winix = data;
  const winixData = state.winix || { configured: false, devices: [] };
  const dysonData = state.dyson || { configured: false, devices: [] };

  const summaryBadge = $("winix-summary-badge");
  const glanceBadge = $("glance-winix-badge");
  const syncLabel = $("winix-sync-label");
  const errBanner = $("winix-error-banner");
  const grid = $("winix-grid");
  const miniList = $("glance-winix-list");

  const latestSync = winixData.synced_at_utc || dysonData.synced_at_utc;
  syncLabel.textContent = latestSync ? `Synced ${fmtTimeShort(latestSync)}` : "";

  const errs = [winixData.error, dysonData.error].filter(Boolean);
  if (errs.length) {
    errBanner.textContent = errs.join(" · ");
    errBanner.classList.remove("hidden");
  } else {
    errBanner.classList.add("hidden");
  }

  const anyConfigured = Boolean(winixData.configured || dysonData.configured);
  if (!anyConfigured) {
    summaryBadge.textContent = "Not Configured";
    summaryBadge.className = "badge badge-muted";
    glanceBadge.textContent = "Setup";
    glanceBadge.className = "badge badge-muted";
    grid.innerHTML =
      '<div class="meta-dim">Add <code>WINIX_*</code> or <code>DYSON_*</code> credentials to <code>.env</code> on your Pi to pull live filter life &amp; air quality.</div>';
    miniList.innerHTML = '<div class="meta-dim">Add purifier credentials in .env</div>';
    return;
  }

  const devices = [...(winixData.devices || []), ...(dysonData.devices || [])];
  if (devices.length === 0) {
    summaryBadge.textContent = "No Devices";
    summaryBadge.className = "badge badge-muted";
    glanceBadge.textContent = "0 Units";
    glanceBadge.className = "badge badge-muted";
    grid.innerHTML = '<div class="meta-dim">No air purifiers found yet.</div>';
    miniList.innerHTML = '<div class="meta-dim">No devices found</div>';
    return;
  }

  const minPct = devices.reduce((acc, d) => {
    if (d.filter_life_pct == null) return acc;
    return acc == null ? d.filter_life_pct : Math.min(acc, d.filter_life_pct);
  }, null);

  if (minPct != null && minPct <= 10) {
    summaryBadge.textContent = `Replace Filter (${minPct}%)`;
    summaryBadge.className = "badge badge-danger";
    glanceBadge.textContent = `${minPct}% Low`;
    glanceBadge.className = "badge badge-danger";
  } else if (minPct != null && minPct <= 20) {
    summaryBadge.textContent = `Filter Low (${minPct}%)`;
    summaryBadge.className = "badge badge-warn";
    glanceBadge.textContent = `${minPct}%`;
    glanceBadge.className = "badge badge-warn";
  } else {
    summaryBadge.textContent = `${devices.length} Online`;
    summaryBadge.className = "badge badge-ok";
    glanceBadge.textContent = minPct != null ? `Min ${minPct}%` : `${devices.length} OK`;
    glanceBadge.className = "badge badge-ok";
  }

  grid.innerHTML = "";
  miniList.innerHTML = "";

  devices.forEach((d) => {
    const pct = d.filter_life_pct;
    const fillCls =
      d.filter_status === "replace_now"
        ? "fill-danger"
        : d.filter_status === "replace_soon"
        ? "fill-warn"
        : "fill-ok";
    const aqiCls =
      d.air_quality === "poor"
        ? "badge-danger"
        : d.air_quality === "fair"
        ? "badge-warn"
        : d.air_quality === "good"
        ? "badge-ok"
        : "badge-muted";
    const isDyson = d.brand === "dyson";
    const pctText = pct != null ? `${pct}%` : "--";
    const barWidth = pct != null ? `${pct}%` : "0%";
    const hrsText = isDyson
      ? `HEPA ${d.hepa_filter_pct != null ? `${d.hepa_filter_pct}%` : "--"} · Carbon ${d.carbon_filter_pct != null ? `${d.carbon_filter_pct}%` : "--"}`
      : d.filter_hours_used != null
      ? `${d.filter_hours_used.toLocaleString()} / ${(d.filter_max_hours || 6480).toLocaleString()}h`
      : "Hours N/A";
    const modeText =
      d.power === "off"
        ? "Off"
        : isDyson && d.heat_mode === "on" && d.heat_target_f != null
        ? `HEAT ${d.heat_target_f}°`
        : (d.mode || "").toUpperCase();
    const fanHtml = buildFanMeterHtml(d);
    const plasmaHtml = isDyson
      ? `<span class="plasma-pill ${d.heat_mode === "on" ? "plasma-on" : "plasma-off"}">${
          d.temp_f != null ? `${d.temp_f}°F` : "--°F"
        }${d.humidity_pct != null ? ` · ${d.humidity_pct}%` : ""}</span>`
      : buildPlasmaHtml(d);
    const rightMetaText = isDyson
      ? [
          d.pm25 != null ? `PM2.5 ${d.pm25}` : null,
          d.voc != null ? `VOC ${d.voc}` : null,
        ]
          .filter(Boolean)
          .join(" · ") || modeText
      : d.air_qvalue
      ? `AQV ${d.air_qvalue}`
      : modeText;

    // Detailed card in Ops-Center tab
    const card = document.createElement("div");
    card.className = "winix-card";
    card.innerHTML = `
      <div class="winix-card-head">
        <div>
          <div class="winix-name"></div>
          <div class="winix-sub"></div>
        </div>
        <span class="badge ${aqiCls}">${d.air_quality !== "unknown" ? `AQ: ${d.air_quality}` : modeText}</span>
      </div>
      <div class="winix-visual-row">
        ${fanHtml}
        ${plasmaHtml}
      </div>
      <div class="winix-meta-row">
        <span>Filter Life Remaining</span>
        <strong>${pctText}</strong>
      </div>
      <div class="filter-bar-track">
        <div class="filter-bar-fill ${fillCls}" style="width:${barWidth}"></div>
      </div>
      <div class="winix-meta-row">
        <span>${hrsText}</span>
        <span>${rightMetaText}</span>
      </div>
    `;
    card.querySelector(".winix-name").textContent = d.alias || d.name || "Air Purifier";
    card.querySelector(".winix-sub").textContent = d.model || d.device_id || "";
    grid.appendChild(card);

    // Graphical card on main Family page right rail
    const aqKey = (d.air_quality || "unknown").toLowerCase();
    const aqPillCls =
      aqKey === "good" ? "aq-good" : aqKey === "fair" ? "aq-fair" : aqKey === "poor" ? "aq-poor" : "aq-unknown";
    const aqLabel = isDyson
      ? d.pm25 != null
        ? `PM2.5 ${d.pm25}`
        : aqKey !== "unknown"
        ? `AQ ${aqKey}`
        : modeText
      : aqKey !== "unknown"
      ? `AQ ${aqKey}${d.air_qvalue ? ` · ${d.air_qvalue}` : ""}`
      : d.air_qvalue
      ? `AQV ${d.air_qvalue}`
      : modeText;

    const mini = document.createElement("div");
    mini.className = "winix-mini-card";
    mini.innerHTML = `
      <div class="winix-mini-top">
        <span class="winix-mini-title">
          <span class="status-dot ${d.power === "on" ? "dot-ok" : "dot-muted"}"></span>
          <span class="winix-mini-name"></span>
        </span>
        <span class="winix-mini-badges">
          <span class="aq-pill ${aqPillCls}">${aqLabel}</span>
        </span>
      </div>
      <div class="winix-visual-row">
        ${fanHtml}
        ${plasmaHtml}
      </div>
      <div class="winix-filter-row">
        <div class="winix-filter-meta">
          <span>Filter · ${modeText}</span>
          <strong>${pctText}</strong>
        </div>
        <div class="filter-bar-track">
          <div class="filter-bar-fill ${fillCls}" style="width:${barWidth}"></div>
        </div>
      </div>
    `;
    mini.querySelector(".winix-mini-name").textContent = d.alias || d.name || "Purifier";
    miniList.appendChild(mini);
  });
}

/* ---------- Render Shark Robot Vacuum ---------- */
const VACUUM_STATUS = { cleaning: "Cleaning", returning: "Returning", docked: "Docked" };

function renderVacuum(data) {
  if (!data) return;
  const v = data.vacuum;
  $("vacuum-card").classList.toggle("hidden", !data.configured);
  if (!data.configured) return;
  const offline = Boolean(data.error) || !v;
  const pct = v ? v.battery_pct : null;
  $("vacuum-name").textContent = v ? v.name : "Vacuum";
  $("vacuum-dot").className = `status-dot ${offline ? "dot-muted" : "dot-ok"}`;
  $("vacuum-status").textContent = offline ? (data.error ? "Offline" : "--") : v.charging ? "Charging" : VACUUM_STATUS[v.status] || "Online";
  $("vacuum-status").className = `aq-pill ${offline ? "aq-unknown" : "aq-good"}`;
  $("vacuum-battery").textContent = pct != null ? `${pct}%` : "--";
  $("vacuum-bar").style.width = `${pct || 0}%`;
  $("vacuum-bar").className = `filter-bar-fill ${pct != null && pct <= 10 ? "fill-danger" : pct != null && pct <= 20 ? "fill-warn" : "fill-ok"}`;
}

/* ---------- Render Lennox Thermostat ---------- */
const THERMOSTAT_STATUS = { heating: "Heating", cooling: "Cooling", off: "Idle" };

function renderThermostat(data) {
  if (!data) return;
  $("thermostat-card").classList.toggle("hidden", !data.configured);
  if (!data.configured) return;
  const t = data.thermostat, offline = Boolean(data.error) || !t;
  $("thermostat-name").textContent = t ? t.name : "Thermostat";
  $("thermostat-dot").className = `status-dot ${offline ? "dot-muted" : "dot-ok"}`;
  $("thermostat-status").textContent = data.login_rejected ? "Sign in again" : offline ? (data.error ? "Offline" : "--") : THERMOSTAT_STATUS[t.operation] || "Online";
  $("thermostat-status").className = `aq-pill ${offline ? "aq-unknown" : "aq-good"}`;
  if (!t) return;
  const targets = [t.heat_to_f != null && `Heat to ${t.heat_to_f}°`, t.cool_to_f != null && `Cool to ${t.cool_to_f}°`].filter(Boolean);
  $("thermostat-target").textContent = targets.join(" · ") || (t.mode === "off" ? "System off" : "");
  $("thermostat-reading").textContent = [`${t.temp_f}°F`, t.humidity_pct != null && `${t.humidity_pct}%`].filter(Boolean).join(" · ");
}

/* ---------- Render Wyze Smart Plug (iPad 40–70% Cycle) ---------- */
function renderPlug(data) {
  if (!data) return;
  const badge = $("plug-status-badge");
  const btnOn = $("btn-plug-on");
  const btnOff = $("btn-plug-off");
  if (!badge) return;
  if (!data.configured) {
    badge.textContent = "iPad Plug: Unconfigured";
    badge.className = "badge badge-muted";
    if (btnOn) btnOn.classList.remove("active");
    if (btnOff) btnOff.classList.remove("active");
    return;
  }
  const batt = data.battery_pct != null ? ` · ${data.battery_pct}%` : "";
  const keyWarn =
    data.key_status === "expiring_soon" && data.key_days_remaining != null
      ? ` · Key ${data.key_days_remaining}d`
      : "";
  badge.title = data.state_checked_utc ? `Checked ${fmtTimeShort(data.state_checked_utc)}` : "";
  if (data.auth_expired || data.key_status === "expired") {
    badge.textContent = "iPad Plug: Key Expired";
    badge.className = "badge badge-danger";
    badge.title = data.error || `Wyze API key expired${data.key_expires_on ? ` (${data.key_expires_on})` : ""}`;
  } else if (data.error) {
    badge.textContent = "iPad Plug: Error";
    badge.className = "badge badge-warn";
    badge.title = data.error;
  } else if (data.is_online === false) {
    badge.textContent = "iPad Plug: Unreachable";
    badge.className = "badge badge-warn";
  } else if (data.is_on === true) {
    badge.textContent = `iPad Plug: ON${batt}${keyWarn}`;
    badge.className = data.key_status === "expiring_soon" ? "badge badge-warn" : "badge badge-ok";
    if (keyWarn) badge.title = `Wyze API key expires ${data.key_expires_on}`;
  } else if (data.is_on === false) {
    badge.textContent = `iPad Plug: OFF${batt}${keyWarn}`;
    badge.className = data.key_status === "expiring_soon" ? "badge badge-warn" : "badge badge-info";
    if (keyWarn) badge.title = `Wyze API key expires ${data.key_expires_on}`;
  } else {
    badge.textContent = `iPad Plug: Ready${batt}${keyWarn}`;
    badge.className = data.key_status === "expiring_soon" ? "badge badge-warn" : "badge badge-muted";
    if (keyWarn) badge.title = `Wyze API key expires ${data.key_expires_on}`;
  }
  if (btnOn) btnOn.classList.toggle("active", data.is_on === true);
  if (btnOff) btnOff.classList.toggle("active", data.is_on === false);
}

/* ---------- Render Pond State & Health ---------- */
function renderPondState(data) {
  if (!data) return;
  state.pond = data;

  const eff = data.effective_status || "no_data";
  const isPlaceholder = eff === "no_data" && !data.sim_mode;
  const statusMap = {
    online: { text: "Online", cls: "badge-ok", dot: "dot-ok" },
    stale: { text: "Stale (>30m)", cls: "badge-warn", dot: "dot-warn" },
    safe_mode: { text: "Safe Mode", cls: "badge-warn", dot: "dot-warn" },
    offline: { text: "Offline", cls: "badge-danger", dot: "dot-danger" },
    no_data: { text: "TBD · Placeholder", cls: "badge-muted", dot: "dot-muted" },
  };
  const meta = statusMap[eff] || statusMap.no_data;

  // Status badges
  const badge = $("pond-status-badge");
  badge.textContent = meta.text;
  badge.className = `badge ${meta.cls}`;

  const glanceBadge = $("glance-pond-badge");
  if (glanceBadge) {
    glanceBadge.textContent = data.sim_mode ? `${meta.text} · SIM` : meta.text;
    glanceBadge.className = `badge ${meta.cls}`;
  }

  $("pond-sim-badge").classList.toggle("hidden", !data.sim_mode);

  // Fault separation (PRD-01): suppress errors while Node 02 is a TBD placeholder
  const faults = isPlaceholder ? [] : ((data.telemetry && data.telemetry.sensor_fault_flags) || []);
  const faultBanner = $("pond-fault-banner");
  if (faults.length > 0) {
    $("pond-fault-list").textContent = faults.join(", ");
    faultBanner.classList.remove("hidden");
  } else {
    faultBanner.classList.add("hidden");
  }

  const alertState = (data.telemetry && data.telemetry.alert_state) || "OK";
  const waterBadge = $("pond-water-alert-badge");
  if (!isPlaceholder && data.telemetry) {
    waterBadge.classList.remove("hidden");
    if (alertState === "CRITICAL") {
      waterBadge.textContent = "Water Critical";
      waterBadge.className = "badge badge-danger";
    } else if (alertState === "WARN") {
      waterBadge.textContent = "Water Warn";
      waterBadge.className = "badge badge-warn";
    } else {
      waterBadge.textContent = "Water OK";
      waterBadge.className = "badge badge-ok";
    }
  } else {
    waterBadge.classList.add("hidden");
  }

  // Tab status dot reflects worst state (neutral while TBD placeholder)
  const tabDot = $("robops-tab-dot");
  if (isPlaceholder) {
    tabDot.className = "status-dot dot-muted";
  } else if (eff === "offline" || alertState === "CRITICAL") {
    tabDot.className = "status-dot dot-danger";
  } else if (eff === "stale" || eff === "safe_mode" || faults.length > 0 || alertState === "WARN") {
    tabDot.className = "status-dot dot-warn";
  } else if (eff === "online") {
    tabDot.className = "status-dot dot-ok";
  } else {
    tabDot.className = "status-dot dot-muted";
  }

  // Live metrics
  const m = (data.telemetry && data.telemetry.metrics) || {};
  const phStr = m.ph != null ? Number(m.ph).toFixed(2) : "--";
  const tdsStr = m.tds_ppm != null ? Math.round(m.tds_ppm) : "--";
  const turbStr = m.turbidity_ntu != null ? Number(m.turbidity_ntu).toFixed(1) : "--";
  const tempCStr = m.water_temp_c != null ? Number(m.water_temp_c).toFixed(1) : "--";
  const tempFStr = m.water_temp_c != null ? `${Math.round((m.water_temp_c * 9) / 5 + 32)}°F` : "°C";

  $("val-ph").textContent = phStr;
  $("val-tds").textContent = tdsStr;
  $("val-turb").textContent = turbStr;
  $("val-temp").textContent = tempCStr;
  $("val-temp-f").textContent = m.water_temp_c != null ? `°C (${tempFStr})` : "°C";

  // Family tab quick backyard glance (optional if tile is shown)
  if ($("glance-ph")) $("glance-ph").textContent = phStr;
  if ($("glance-temp")) $("glance-temp").textContent = m.water_temp_c != null ? `${tempCStr}°C` : "--";
  if ($("glance-tds")) $("glance-tds").textContent = m.tds_ppm != null ? `${tdsStr} ppm` : "--";
  if ($("glance-turb")) $("glance-turb").textContent = m.turbidity_ntu != null ? `${turbStr} NTU` : "--";

  // Health strip
  const h = data.health || {};
  $("health-last").textContent = fmtRelativeAge(data.age_seconds);
  $("health-rssi").textContent = h.rssi_dbm != null ? `${h.rssi_dbm} dBm` : "--";
  $("health-uptime").textContent = fmtUptime(h.uptime_s);
  $("health-delivery").textContent = data.samples_24h
    ? `${data.delivery_pct_24h}% (${data.samples_24h})`
    : "--";
  $("health-reset").textContent = h.reset_reason
    ? `${h.reset_reason} (${h.crash_count ?? 0})`
    : "--";
}

/* ---------- Pure Inline SVG Trend Charts (Zero External Libraries) ---------- */
function renderSvgChart(containerId, points, key, color, rangeLabelId) {
  const el = $(containerId);
  const valid = points
    .map((p, idx) => ({ idx, val: p[key], ts: p.ts_utc }))
    .filter((p) => p.val != null && !Number.isNaN(Number(p.val)));

  if (valid.length < 2) {
    el.innerHTML = '<div class="chart-empty">TBD — Node 02 in development</div>';
    return;
  }

  const vals = valid.map((p) => Number(p.val));
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = max - min || 1;
  const padMin = min - span * 0.12;
  const padMax = max + span * 0.12;

  if (rangeLabelId) {
    const dec = key === "ph" ? 2 : key === "tds_ppm" ? 0 : 1;
    $(rangeLabelId).textContent = `Min ${min.toFixed(dec)} · Max ${max.toFixed(dec)}`;
  }

  const W = 400;
  const H = 92;
  const coords = valid.map((p, i) => {
    const x = (i / (valid.length - 1)) * W;
    const y = H - ((Number(p.val) - padMin) / (padMax - padMin)) * (H - 12) - 6;
    return [x.toFixed(1), y.toFixed(1)];
  });

  const linePath = coords.map((c, i) => `${i === 0 ? "M" : "L"}${c[0]},${c[1]}`).join(" ");
  const areaPath = `${linePath} L${W},${H} L0,${H} Z`;
  const last = coords[coords.length - 1];
  const gradId = `grad-${containerId}`;

  el.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
      <defs>
        <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${color}" stop-opacity="0.32" />
          <stop offset="100%" stop-color="${color}" stop-opacity="0.0" />
        </linearGradient>
      </defs>
      <line x1="0" y1="${H * 0.5}" x2="${W}" y2="${H * 0.5}" stroke="rgba(255,255,255,0.06)" stroke-dasharray="4 4" />
      <path d="${areaPath}" fill="url(#${gradId})" />
      <path d="${linePath}" fill="none" stroke="${color}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" />
      <circle cx="${last[0]}" cy="${last[1]}" r="4" fill="${color}" />
    </svg>
  `;
}

function renderAllCharts(points) {
  state.history = points || [];
  renderSvgChart("chart-ph", state.history, "ph", "#38bdf8", "range-ph");
  renderSvgChart("chart-temp", state.history, "water_temp_c", "#fbbf24", "range-temp");
  renderSvgChart("chart-tds", state.history, "tds_ppm", "#34d399", "range-tds");
  renderSvgChart("chart-turb", state.history, "turbidity_ntu", "#c084fc", "range-turb");
}

export {
  buildFanMeterHtml, buildPlasmaHtml, renderDyson, renderWinix, renderVacuum, renderThermostat,
  renderPlug, renderPondState, renderSvgChart, renderAllCharts,
};
