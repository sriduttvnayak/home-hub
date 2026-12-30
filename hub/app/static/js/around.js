import { state, $, fmtTimeShort, weatherSvg, escapeHtml } from "./core.js";
import { renderUvTempChart } from "./weather-chart.js";

async function maybeRefreshCommuteOnTab() {
  try {
    const res = await fetch("/api/commute/refresh?source=tab", { method: "POST" });
    if (res.ok) renderCommute(await res.json());
  } catch {
    /* ignore transient fetch errors; cached tiles remain visible */
  }
}


/* ---------- Around Tab: Windy Map, UV/Temp Chart, AQI, 6-Day Forecast, Get Around ---------- */
const WINDY_REFRESH_MS = 6 * 60 * 60 * 1000; // Refresh Windy map data only every 6 hours
const WINDY_MIN_GUST_MPH = 25; // Show Windy radar only when wind gusts exceed 25 mph in the next 48 hours
const WINDY_HORIZON_MS = 48 * 60 * 60 * 1000;
const KMH_PER_MPH = 1.60934;

function hourKeyInTz(d, tz) {
  if (tz) {
    try {
      const parts = Object.fromEntries(
        new Intl.DateTimeFormat("en-CA", {
          timeZone: tz,
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
          hour: "2-digit",
          hourCycle: "h23",
        }).formatToParts(d).map((p) => [p.type, p.value]),
      );
      return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:00`;
    } catch {
      /* fall back to local clock */
    }
  }
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:00`;
}

function isWindyMapNeeded(weather, now = new Date()) {
  if (!weather) return false;
  const toMph = (v) => {
    if (v == null || Number.isNaN(Number(v))) return 0;
    return weather.wind_units === "km/h" ? Number(v) / KMH_PER_MPH : Number(v);
  };
  if (toMph(weather.current && weather.current.wind_gust) > WINDY_MIN_GUST_MPH) return true;
  const hours = weather.hourly_gusts_48h || [];
  if (!hours.length) return false;
  const nowKey = hourKeyInTz(now, weather.timezone);
  const endKey = hourKeyInTz(new Date(now.getTime() + WINDY_HORIZON_MS), weather.timezone);
  return hours.some((h) => h && h.time >= nowKey && h.time < endKey && toMph(h.gust) > WINDY_MIN_GUST_MPH);
}

function syncWindyVisibility(weather = state.weather) {
  const needed = isWindyMapNeeded(weather);
  const card = $("around-map-card");
  const grid = $("around-grid");
  if (card) card.classList.toggle("hidden", !needed);
  if (grid) grid.classList.toggle("no-windy-map", !needed);
  if (!needed && state.windyLoaded) unloadWindyMap();
  return needed;
}

function updateWindyPlayButton() {
  const btn = $("btn-windy-play");
  if (!btn) return;
  btn.textContent = state.windyPlaying ? "■ Stop" : "▶ Play";
  btn.classList.toggle("active", state.windyPlaying);
  btn.setAttribute("aria-pressed", String(state.windyPlaying));
}

function unloadWindyMap() {
  const iframe = $("windy-iframe");
  if (iframe) iframe.src = "about:blank";
  state.windyLoaded = false;
  state.windyPlaying = false;
  updateWindyPlayButton();
}

function ensureWindyMap(forceReload = false) {
  if (!syncWindyVisibility(state.weather)) return;
  const iframe = $("windy-iframe");
  if (!iframe) return;
  const isStale = Date.now() - state.windyLoadedAt >= WINDY_REFRESH_MS;
  if (state.windyLoaded && !forceReload && !isStale) return;
  const lat = Number((state.weather && state.weather.lat) || 37.7749);
  const lon = Number((state.weather && state.weather.lon) || -122.4194);
  const zoom = 11;
  // Offset the map center slightly NW so the home marker/wind label (detailLat/detailLon)
  // sits in quadrant 4 (bottom-right), clear of the top-center Windy.com logo (cross-origin iframe).
  const w = iframe.clientWidth || 640;
  const h = iframe.clientHeight || 320;
  const degPerPxLon = 360 / (256 * Math.pow(2, zoom));
  const degPerPxLat = degPerPxLon * Math.cos((lat * Math.PI) / 180);
  const mapLat = (lat + h * 0.20 * degPerPxLat).toFixed(4);
  const mapLon = (lon - w * 0.18 * degPerPxLon).toFixed(4);
  const overlay = state.windyOverlay || "wind";
  const playParam = state.windyPlaying ? "&play=1" : "";
  // product=hrrr is NOAA's 3km US model (~36-48h horizon instead of ECMWF's 10-day timeline)
  iframe.src =
    `https://embed.windy.com/embed2.html?lat=${mapLat}&lon=${mapLon}&detailLat=${lat}&detailLon=${lon}` +
    `&zoom=${zoom}&level=surface&overlay=${overlay}&product=hrrr&menu=&message=true&marker=true` +
    `&calendar=now&pressure=&type=map&location=coordinates&detail=&metricWind=mph&metricTemp=%C2%B0F&radarRange=-1${playParam}`;
  state.windyLoaded = true;
  state.windyLoadedAt = Date.now();
  updateWindyPlayButton();
}

function renderAroundWeather(data) {
  if (!data) return;
  const windyNeeded = syncWindyVisibility(data);
  if (windyNeeded && state.activeTab === "around" && !state.windyLoaded) {
    const nightEl = $("night-overlay");
    const awake = !nightEl || nightEl.classList.contains("hidden");
    const hour = new Date().getHours();
    const { night_start_hour: startH, night_end_hour: endH } = state.kiosk;
    const inNightWindow = startH > endH ? (hour >= startH || hour < endH) : (hour >= startH && hour < endH);
    if (awake && !inNightWindow) ensureWindyMap();
  }
  const loc = data.location || "My City";
  if ($("around-wx-loc")) $("around-wx-loc").textContent = loc;
  if ($("around-uv-title")) $("around-uv-title").textContent = loc;

  // Live Home windspeed, direction & gusts badge on the map header
  const windBadge = $("around-home-wind");
  if (windBadge && data.current) {
    const unit = data.wind_units || "mph";
    const spd = data.current.wind != null ? data.current.wind : "--";
    const dir = data.current.wind_dir ? ` ${data.current.wind_dir}` : "";
    const gust = data.current.wind_gust != null ? ` · Gust ${data.current.wind_gust} ${unit}` : "";
    windBadge.textContent = `Home: ${spd} ${unit}${dir}${gust}`;
  }

  // Current AQI
  const aqi = data.aqi;
  if (aqi && $("around-aqi-num")) {
    $("around-aqi-num").textContent = aqi.us_aqi != null ? aqi.us_aqi : "--";
    const badge = $("around-aqi-badge");
    if (badge) {
      badge.textContent = aqi.category || "--";
      badge.className =
        aqi.us_aqi <= 50
          ? "badge badge-ok"
          : aqi.us_aqi <= 100
          ? "badge badge-warn"
          : "badge badge-danger";
    }
    if ($("around-pm25")) $("around-pm25").textContent = aqi.pm2_5 != null ? `${aqi.pm2_5}` : "--";
    if ($("around-pm10")) $("around-pm10").textContent = aqi.pm10 != null ? `${aqi.pm10}` : "--";
    if ($("around-o3")) $("around-o3").textContent = aqi.ozone != null ? `${aqi.ozone}` : "--";
  }

  // Hourly UV line + Temp bar chart (with sunrise/sunset markers)
  renderUvTempChart(data.hourly_uv_temp || [], data);

  // Today + next 5 days (large high-contrast 3x2 cards)
  const list = $("around-forecast-list");
  if (list) {
    list.innerHTML = "";
    const windUnit = data.wind_units || "mph";
    (data.daily || []).slice(0, 6).forEach((d, idx) => {
      const dt = new Date(`${d.date}T12:00:00`);
      const dayLbl = idx === 0 ? "Today" : dt.toLocaleDateString([], { weekday: "short", day: "numeric" });
      const uvVal = d.uv_max != null ? Math.round(d.uv_max) : null;
      const uvCls = uvVal >= 8 ? "uv-very-high" : uvVal >= 6 ? "uv-high" : "";
      const gustStrong = d.gust_max != null && d.gust_max >= 30;
      const windTxt =
        d.wind_max != null
          ? d.gust_max != null
            ? `${d.wind_max}/${d.gust_max} ${windUnit}`
            : `${d.wind_max} ${windUnit}`
          : "--";
      const topRight =
        d.precip_pct >= 20
          ? `<span class="around-fc-rain">${d.precip_pct}%</span>`
          : `<span class="around-fc-dry">${escapeHtml(d.label)}</span>`;

      const card = document.createElement("div");
      card.className = `around-fc-card ${idx === 0 ? "is-today" : ""}`;
      card.title = `${dayLbl}: ${d.label}`;
      card.innerHTML = `
        <div class="around-fc-top">
          <span class="around-fc-day">${dayLbl}</span>
          ${topRight}
        </div>
        <div class="around-fc-mid">
          <span class="around-fc-icon">${weatherSvg(d.icon)}</span>
          <div class="around-fc-temps">
            <span class="around-fc-hi">${d.high}°</span>
            <span class="around-fc-lo">${d.low}°</span>
          </div>
        </div>
        <div class="around-fc-bot">
          <span class="${uvCls}">${uvVal != null ? `UV ${uvVal}` : ""}</span>
          <span class="${gustStrong ? "wind-strong" : ""}">${windTxt}</span>
        </div>
      `;
      list.appendChild(card);
    });
  }

  // Secondary city weather card: matching Temps/UV chart + next 4 days horizontal tiles
  const sec = data.secondary_city;
  const secCard = $("secondary-city-card");
  if (secCard) secCard.classList.toggle("hidden", !sec);
  if (sec) {
    if ($("secondary-city-title")) $("secondary-city-title").textContent = sec.location || "Secondary City";
    const secBadge = $("blr-aqi-badge");
    if (secBadge && sec.us_aqi != null) {
      secBadge.textContent = `AQI ${sec.us_aqi}`;
      secBadge.className =
        sec.us_aqi <= 50 ? "badge badge-ok" : sec.us_aqi <= 100 ? "badge badge-warn" : "badge badge-danger";
    }
    renderUvTempChart(sec.hourly_uv_temp || [], sec, {
      elId: "blr-uv-temp-chart",
      summaryId: "blr-uv-summary",
      prefix: "blr",
      unit: sec.units || "°C",
      height: 148,
    });
    const bDaily = $("blr-daily");
    if (bDaily) {
      bDaily.innerHTML = "";
      const next4 = (sec.daily || []).slice(1, 5);
      const daysToShow = next4.length >= 4 ? next4 : (sec.daily || []).slice(0, 4);
      daysToShow.forEach((d) => {
        const dt = new Date(`${d.date}T12:00:00`);
        const lbl = dt.toLocaleDateString([], { weekday: "short", day: "numeric" });
        const rainTxt = d.precip_pct >= 20 ? `<span class="blr-day-rain">${d.precip_pct}%</span>` : "";
        const cell = document.createElement("div");
        cell.className = "blr-day";
        cell.title = `${lbl}: ${d.label}`;
        cell.innerHTML = `
          <div class="blr-day-top">
            <span class="blr-day-lbl">${lbl}</span>
            ${rainTxt}
          </div>
          <div class="blr-day-mid">
            <span class="blr-day-icon">${weatherSvg(d.icon)}</span>
            <span class="blr-day-temps">${d.high}°<span class="blr-day-lo">${d.low}°</span></span>
          </div>
        `;
        bDaily.appendChild(cell);
      });
    }
  }
}

function _safeLogoUrl(url) {
  if (typeof url !== "string") return "";
  const trimmed = url.trim();
  if (trimmed.startsWith("/config-logos/") || trimmed.startsWith("/static/") || trimmed.startsWith("https://")) {
    return trimmed;
  }
  return "";
}

function commuteTileTheme(route) {
  const defaultPin =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 21s-6-5.2-6-10a6 6 0 1 1 12 0c0 4.8-6 10-6 10z"/><circle cx="12" cy="11" r="2.2"/></svg>';
  const safeUrl = _safeLogoUrl(route.logo_url);
  const isPhoto = Boolean(safeUrl);
  const visual = safeUrl
    ? `<img src="${escapeHtml(safeUrl)}" alt="${escapeHtml(route.name || "")}" />`
    : route.logo_svg || defaultPin;
  return {
    bg: route.bg || "var(--surface-2)",
    border: route.border || "rgba(255,255,255,0.08)",
    color: route.color || "#38bdf8",
    isPhoto,
    svg: visual,
  };
}

function renderCommute(data) {
  if (!data) return;
  state.commute = data;
  const syncLbl = $("commute-sync-label");
  if (syncLbl) {
    syncLbl.textContent = data.synced_at_utc
      ? ` · ${fmtTimeShort(data.synced_at_utc)}`
      : " · 7a–8p";
  }
  const list = $("commute-list");
  if (!list) return;
  const routes = data.routes || [];
  if (!data.configured || routes.length === 0) {
    list.innerHTML = '<div class="meta-dim">Configure config/commute.yaml on Pi</div>';
    return;
  }
  list.innerHTML = "";
  routes.forEach((r) => {
    const theme = commuteTileTheme(r);
    const tile = document.createElement("div");
    tile.className = "commute-tile";
    tile.style.background = theme.bg;
    tile.style.borderColor = theme.border;
    const delayTip =
      r.live_traffic && r.traffic_delay_min > 0
        ? ` · +${r.traffic_delay_min}m traffic`
        : r.live_traffic
        ? " · Live traffic"
        : "";
    tile.title = `${r.name}${r.distance_mi != null ? ` · ${r.distance_mi} mi` : ""}${delayTip}`;
    const num = r.duration_min != null ? r.duration_min : "--";
    const trafficCls =
      r.live_traffic && (r.traffic === "clear" || r.traffic === "moderate" || r.traffic === "heavy")
        ? ` traffic-${r.traffic}`
        : "";
    const trafficDot = r.live_traffic
      ? `<span class="commute-traffic-dot${trafficCls}" aria-label="Live traffic: ${escapeHtml(r.traffic || "clear")}"></span>`
      : "";
    tile.innerHTML = `
      <div class="commute-bg-logo ${theme.isPhoto ? "is-photo" : ""}" style="color:${escapeHtml(theme.color)}">${theme.svg}</div>
      <div class="commute-tile-time">
        ${trafficDot}
        <span class="commute-min-num${trafficCls}">${num}</span>
        <span class="commute-min-unit">min</span>
      </div>
    `;
    list.appendChild(tile);
  });
}

export {
  maybeRefreshCommuteOnTab, isWindyMapNeeded, syncWindyVisibility, updateWindyPlayButton, unloadWindyMap,
  ensureWindyMap, renderAroundWeather, commuteTileTheme, renderCommute,
};
