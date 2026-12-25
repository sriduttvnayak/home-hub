(() => {
  "use strict";

  const state = {
    activeTab: "family",
    calMode: "3day",
    selectedPerson: "ALL",
    historyHours: 24,
    calendar: null,
    weather: null,
    winix: null,
    stocks: null,
    commute: null,
    windyOverlay: "wind",
    windyLoaded: false,
    windyLoadedAt: 0,
    stocksPage: 0,
    pond: null,
    history: [],
    health: null,
    bootId: null,
    wsConnected: false,
    lastGoodSync: null,
    kiosk: { night_start_hour: 22, night_end_hour: 6, reload_hour: 3 },
    nightManual: false,
    nightPeekUntil: 0,
  };

  const $ = (id) => document.getElementById(id);

  /* ---------- Utilities ---------- */
  function fmtTimeShort(iso) {
    if (!iso) return "--";
    const d = new Date(iso);
    return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }

  function fmtRelativeAge(ageSeconds) {
    if (ageSeconds == null) return "No data";
    if (ageSeconds < 60) return `${ageSeconds}s ago`;
    if (ageSeconds < 3600) return `${Math.floor(ageSeconds / 60)}m ago`;
    const h = Math.floor(ageSeconds / 3600);
    const m = Math.floor((ageSeconds % 3600) / 60);
    return `${h}h ${m}m ago`;
  }

  function fmtUptime(sec) {
    if (sec == null) return "--";
    const d = Math.floor(sec / 86400);
    const h = Math.floor((sec % 86400) / 3600);
    const m = Math.floor((sec % 3600) / 60);
    if (d > 0) return `${d}d ${h}h`;
    if (h > 0) return `${h}h ${m}m`;
    return `${m}m`;
  }

  function localDateKey(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function weatherSvg(icon) {
    const svgs = {
      sun: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32 1.41-1.41"/></svg>',
      "sun-cloud": '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2v2m4.93 1.07-1.41 1.41M20 12h2M6.34 7.76 4.93 6.34"/><path d="M8 15a4 4 0 1 1 3.87-5A3.5 3.5 0 1 1 16.5 17H8a3 3 0 0 1 0-6"/></svg>',
      cloud: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2"><path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/></svg>',
      rain: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 13v8M8 13v8M12 15v8"/><path d="M20 16.58A5 5 0 0 0 18 7h-1.26A8 8 0 1 0 4 15.25"/></svg>',
      fog: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 14h16M4 18h12M6 10h12"/></svg>',
      storm: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 16.9A5 5 0 0 0 18 7h-1.26a8 8 0 1 0-11.62 9"/><polyline points="13 11 9 17 15 17 11 23"/></svg>',
    };
    return svgs[icon] || svgs.cloud;
  }

  /* ---------- Clock, Night Mode (10 PM–6 AM), 3 AM Silent Reload ---------- */
  function tickClock() {
    const now = new Date();
    $("clock-time").textContent = now.toLocaleTimeString([], {
      hour: "numeric",
      minute: "2-digit",
    });
    $("clock-date").textContent = now.toLocaleDateString([], {
      weekday: "long",
      month: "short",
      day: "numeric",
    });
    $("night-clock").textContent = now.toLocaleTimeString([], {
      hour: "numeric",
      minute: "2-digit",
    });
    if ($("blr-ist-clock")) {
      const sec = state.weather && state.weather.secondary_city;
      const tz = (sec && sec.timezone) || "UTC";
      const abbr = (sec && sec.tz_abbr) || "";
      try {
        const tStr = now.toLocaleTimeString([], {
          timeZone: tz,
          hour: "numeric",
          minute: "2-digit",
        });
        $("blr-ist-clock").textContent = abbr ? `${tStr} ${abbr}` : tStr;
      } catch {
        $("blr-ist-clock").textContent = "--:--";
      }
    }

    const hour = now.getHours();
    const { night_start_hour: startH, night_end_hour: endH, reload_hour: reloadH } = state.kiosk;

    // 3 AM silent Safari reload (once per date) per PRD-01
    if (hour === reloadH && now.getMinutes() === 0) {
      const todayKey = localDateKey(now);
      if (sessionStorage.getItem("hub_last_reload_day") !== todayKey) {
        sessionStorage.setItem("hub_last_reload_day", todayKey);
        window.location.reload();
        return;
      }
    }

    // Pure-black night overlay between 10 PM and 6 AM (unless tapped to peek for 15s)
    const inNightWindow = startH > endH ? (hour >= startH || hour < endH) : (hour >= startH && hour < endH);
    const shouldShowNight = (inNightWindow || state.nightManual) && Date.now() > state.nightPeekUntil;
    $("night-overlay").classList.toggle("hidden", !shouldShowNight);
  }

  /* ---------- Tab Switching (<150ms instant DOM toggle) ---------- */
  function switchTab(tab) {
    state.activeTab = tab;
    document.querySelectorAll(".tab-btn").forEach((b) => {
      const active = b.dataset.tab === tab;
      b.classList.toggle("active", active);
      b.setAttribute("aria-selected", String(active));
    });
    $("view-family").classList.toggle("active", tab === "family");
    if ($("view-around")) $("view-around").classList.toggle("active", tab === "around");
    $("view-robops").classList.toggle("active", tab === "robops");
    if (tab === "robops") {
      fetchHistory();
    } else if (tab === "around") {
      ensureWindyMap();
      requestAnimationFrame(() => {
        if (state.weather) renderAroundWeather(state.weather);
        if (state.commute) renderCommute(state.commute);
      });
    }
  }

  /* ---------- Around Tab: Windy Map, UV/Temp Chart, AQI, 6-Day Forecast, Get Around ---------- */
  const WINDY_REFRESH_MS = 6 * 60 * 60 * 1000; // Refresh Windy map data only every 6 hours

  function ensureWindyMap(forceReload = false) {
    const iframe = $("windy-iframe");
    if (!iframe) return;
    const isStale = Date.now() - state.windyLoadedAt >= WINDY_REFRESH_MS;
    if (state.windyLoaded && !forceReload && !isStale) return;
    const lat = (state.weather && state.weather.lat) || 37.7749;
    const lon = (state.weather && state.weather.lon) || -122.4194;
    const overlay = state.windyOverlay || "wind";
    // product=hrrr is NOAA's 3km US model (~36-48h horizon instead of ECMWF's 10-day timeline)
    iframe.src =
      `https://embed.windy.com/embed2.html?lat=${lat}&lon=${lon}&detailLat=${lat}&detailLon=${lon}` +
      `&zoom=11&level=surface&overlay=${overlay}&product=hrrr&menu=&message=true&marker=true` +
      `&calendar=now&pressure=&type=map&location=coordinates&detail=&metricWind=mph&metricTemp=%C2%B0F&radarRange=-1&play=1`;
    state.windyLoaded = true;
    state.windyLoadedAt = Date.now();
  }

  function smoothSvgPath(pts) {
    if (!pts.length) return "";
    if (pts.length === 1) return `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
    let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[Math.max(0, i - 1)];
      const p1 = pts[i];
      const p2 = pts[i + 1];
      const p3 = pts[Math.min(pts.length - 1, i + 2)];
      const cp1x = p1[0] + (p2[0] - p0[0]) / 6;
      const cp1y = p1[1] + (p2[1] - p0[1]) / 6;
      const cp2x = p2[0] - (p3[0] - p1[0]) / 6;
      const cp2y = p2[1] - (p3[1] - p1[1]) / 6;
      d += ` C${cp1x.toFixed(1)},${cp1y.toFixed(1)} ${cp2x.toFixed(1)},${cp2y.toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
    }
    return d;
  }

  function sunIconSvg(isRise, size = 13) {
    // Graphical sunrise (golden sun rising over horizon) vs sunset (coral sun setting below horizon)
    if (isRise) {
      return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v3M5.6 8.6l2.1 2.1M18.4 8.6l-2.1 2.1M3 17h18"/><path d="M7 17a5 5 0 0 1 10 0" fill="currentColor" fill-opacity="0.28"/><path d="M12 11V7m-2 2 2-2 2 2"/></svg>`;
    }
    return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5.6 10.6l2.1 2.1M18.4 10.6l-2.1 2.1M3 17h18"/><path d="M7 17a5 5 0 0 1 10 0" fill="currentColor" fill-opacity="0.28"/><path d="M12 6v5m-2-2 2 2 2-2"/></svg>`;
  }

  function getMoonPhaseInfo(date = new Date()) {
    // Synodic month = 29.53058867 days; known New Moon epoch: 2000-01-06T18:14:00Z
    const synodicMs = 29.53058867 * 86400000;
    const refNewMoon = Date.UTC(2000, 0, 6, 18, 14, 0);
    const phase = ((((date.getTime() - refNewMoon) % synodicMs) + synodicMs) % synodicMs) / synodicMs;
    const illum = (1 - Math.cos(2 * Math.PI * phase)) / 2;
    let name = "New Moon";
    if (phase >= 0.03 && phase < 0.22) name = "Waxing Crescent";
    else if (phase >= 0.22 && phase < 0.28) name = "First Quarter";
    else if (phase >= 0.28 && phase < 0.47) name = "Waxing Gibbous";
    else if (phase >= 0.47 && phase < 0.53) name = "Full Moon";
    else if (phase >= 0.53 && phase < 0.72) name = "Waning Gibbous";
    else if (phase >= 0.72 && phase < 0.78) name = "Last Quarter";
    else if (phase >= 0.78 && phase < 0.97) name = "Waning Crescent";
    return { phase, illum, name };
  }

  function renderMoonSvg(mx, my, date = new Date()) {
    const { phase, illum, name } = getMoonPhaseInfo(date);
    const r = 7.5;
    const haloOp = (0.04 + illum * 0.14).toFixed(3);
    const pct = Math.round(illum * 100);

    let litSvg = "";
    if (phase < 0.015 || phase > 0.985) {
      // New Moon: subtle earthshine rim only
      litSvg = `<circle cx="0" cy="0" r="${r}" fill="none" stroke="rgba(226,232,240,0.34)" stroke-width="0.9" />`;
    } else if (Math.abs(phase - 0.5) < 0.015) {
      // Full Moon
      litSvg = `<circle cx="0" cy="0" r="${r}" fill="#f1f5f9" />`;
    } else {
      const waxing = phase < 0.5;
      const cosP = Math.cos(2 * Math.PI * phase);
      const rx = (Math.abs(cosP) * r).toFixed(2);
      const outerSweep = waxing ? 1 : 0;
      // Terminator sweep from (0, +r) back to (0, -r):
      // Waxing crescent (cos>0): 0 | Waxing gibbous (cos<0): 1
      // Waning gibbous (cos<0): 0  | Waning crescent (cos>0): 1
      const innerSweep = waxing ? (cosP > 0 ? 0 : 1) : (cosP < 0 ? 0 : 1);
      const d = `M 0 ${-r} A ${r} ${r} 0 0 ${outerSweep} 0 ${r} A ${rx} ${r} 0 0 ${innerSweep} 0 ${-r} Z`;
      litSvg = `<path d="${d}" fill="#f1f5f9" />`;
    }

    return `
      <g transform="translate(${mx.toFixed(1)}, ${my.toFixed(1)})" opacity="0.92">
        <title>${name} (${pct}%)</title>
        <circle cx="0" cy="0" r="${(r + 4.5).toFixed(1)}" fill="rgba(226,232,240,${haloOp})" />
        <circle cx="0" cy="0" r="${r}" fill="rgba(15,23,42,0.78)" stroke="rgba(226,232,240,0.18)" stroke-width="0.6" />
        ${litSvg}
      </g>
    `;
  }

  function renderUvTempChart(points, weatherData, opts = {}) {
    const elId = opts.elId || "around-uv-temp-chart";
    const summaryId = opts.summaryId || "around-uv-summary";
    const prefix = opts.prefix || "sj";
    const unitSym = opts.unit || "°";

    const el = $(elId);
    if (!el) return;
    if (!points || points.length < 2) {
      el.innerHTML = '<div class="chart-empty">Waiting for hourly Temp &amp; UV data…</div>';
      return;
    }

    const temps = points.map((p) => (p.temp != null ? p.temp : 55));
    const peakTemp = Math.max(...temps);
    const uvs = points.map((p) => (p.uv != null ? p.uv : 0));
    const peakUv = Math.max(...uvs);

    // Update quick-glance summary badge in header with graphical sunrise & sunset icons
    const sumEl = $(summaryId);
    if (sumEl) {
      const uvCat =
        peakUv >= 8 ? "Very High" : peakUv >= 6 ? "High" : peakUv >= 3 ? "Moderate" : "Low";
      const riseHtml =
        weatherData && weatherData.today_sunrise
          ? ` <span class="sun-inline sun-rise">${sunIconSvg(true, 13)}<span>${weatherData.today_sunrise}</span></span>`
          : "";
      const setHtml =
        weatherData && weatherData.today_sunset
          ? ` <span class="sun-inline sun-set">${sunIconSvg(false, 13)}<span>${weatherData.today_sunset}</span></span>`
          : "";
      sumEl.innerHTML = `<span>Peak ${peakTemp}${unitSym} · UV ${peakUv.toFixed(1)} (${uvCat})</span>${riseHtml}${setHtml}`;
      sumEl.className =
        peakUv >= 8 ? "badge badge-danger" : peakUv >= 6 ? "badge badge-warn" : "badge badge-info";
    }

    // Use real rendered container dimensions so SVG text & circles are NEVER squished (1:1 aspect ratio)
    const rect = el.getBoundingClientRect();
    const W = Math.max(420, Math.round(rect.width || 620));
    const H = Math.max(115, Math.round(rect.height || opts.height || 168));
    const padL = 12;
    const padR = 12;
    const padT = 26;
    const padB = 22;
    const plotW = W - padL - padR;
    const plotH = Math.max(60, H - padT - padB);
    const baseY = padT + plotH;

    const minT = Math.min(...temps) - 5;
    const maxT = peakTemp + 3;
    const spanT = Math.max(1, maxT - minT);
    const maxUv = Math.max(5, Math.ceil(peakUv + 1.2));

    const n = points.length;
    const slotW = plotW / n;
    const barW = Math.max(14, Math.min(26, slotW * 0.62));

    // Build smooth horizontal sky-phase gradient (Daylight -> Dusk -> Twilight -> Night -> Dawn -> Daylight)
    const sunEvents = (weatherData && weatherData.sun_events) || [];
    const tStart = points[0].time ? new Date(points[0].time).getTime() : 0;
    const tSpanMs = Math.max(1, n * 3600 * 1000);
    const rises = sunEvents
      .filter((e) => e.type === "sunrise")
      .map((e) => new Date(e.time).getTime())
      .filter((t) => !Number.isNaN(t));
    const sets = sunEvents
      .filter((e) => e.type === "sunset")
      .map((e) => new Date(e.time).getTime())
      .filter((t) => !Number.isNaN(t));

    function skyPhaseAt(tsMs, fallbackUv) {
      if (!tsMs || (!rises.length && !sets.length)) {
        return (fallbackUv || 0) > 0
          ? { color: "#0ea5e9", op: 0.16, night: false }
          : { color: "#020617", op: 0.55, night: true };
      }
      // Check proximity to sunrise / sunset in minutes
      for (const r of rises) {
        const dm = (tsMs - r) / 60000;
        if (dm >= -75 && dm < -35) return { color: "#312e81", op: 0.36, night: true };   // Pre-dawn twilight
        if (dm >= -35 && dm < -8) return { color: "#9d4edd", op: 0.30, night: false };   // Dawn violet-rose
        if (dm >= -8 && dm <= 28) return { color: "#f59e0b", op: 0.28, night: false };   // Sunrise gold
      }
      for (const s of sets) {
        const dm = (tsMs - s) / 60000;
        if (dm >= -40 && dm < -5) return { color: "#f97316", op: 0.28, night: false };   // Golden hour / dusk
        if (dm >= -5 && dm < 22) return { color: "#db2777", op: 0.24, night: false };    // Sunset rose-magenta
        if (dm >= 22 && dm <= 60) return { color: "#312e81", op: 0.38, night: true };    // Evening twilight
      }
      // Determine day vs night relative to today's/tomorrow's rise & set
      const prevRise = rises.filter((r) => r <= tsMs).sort((a, b) => b - a)[0];
      const prevSet = sets.filter((s) => s <= tsMs).sort((a, b) => b - a)[0];
      const isDay =
        prevRise != null && (prevSet == null || prevRise > prevSet);
      return isDay
        ? { color: "#0ea5e9", op: 0.16, night: false }
        : { color: "#020617", op: 0.58, night: true };
    }

    const skyStops = [];
    const nightSpans = [];
    let curNightStart = null;
    const samples = 32;
    for (let s = 0; s <= samples; s++) {
      const frac = s / samples;
      const ts = tStart ? tStart + frac * tSpanMs : 0;
      const idxApprox = Math.min(n - 1, Math.floor(frac * n));
      const phase = skyPhaseAt(ts, points[idxApprox] && points[idxApprox].uv);
      skyStops.push(
        `<stop offset="${(frac * 100).toFixed(1)}%" stop-color="${phase.color}" stop-opacity="${phase.op}" />`
      );
      if (phase.night && curNightStart === null) curNightStart = frac;
      if (!phase.night && curNightStart !== null) {
        nightSpans.push([curNightStart, frac]);
        curNightStart = null;
      }
    }
    if (curNightStart !== null) nightSpans.push([curNightStart, 1]);

    // Stars, crescent moon & subtle shooting star strictly inside night sky spans
    let nightDecorHtml = "";
    nightSpans.forEach(([f0, f1], spanIdx) => {
      const spanW = (f1 - f0) * plotW;
      if (spanW < 42) return;
      const x0 = padL + f0 * plotW;
      const starCount = Math.min(26, Math.max(8, Math.floor(spanW / 14)));
      for (let k = 0; k < starCount; k++) {
        // Deterministic pseudo-random layout so stars don't jump on re-render
        const h1 = Math.sin((k + 1) * 12.9898 + spanIdx * 78.233) * 43758.5453;
        const h2 = Math.sin((k + 1) * 93.989 + spanIdx * 19.19) * 24634.6345;
        const rx = h1 - Math.floor(h1);
        const ry = h2 - Math.floor(h2);
        const sx = x0 + 8 + rx * (spanW - 16);
        const sy = padT + 6 + ry * (plotH * 0.62);
        const r = k % 5 === 0 ? 1.4 : k % 2 === 0 ? 1.0 : 0.7;
        const cls = k % 4 === 0 ? "sky-star-twinkle" : k % 7 === 0 ? "sky-star-twinkle-slow" : "";
        const op = k % 3 === 0 ? 0.85 : 0.5;
        nightDecorHtml += `<circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="${r}" fill="#e2e8f0" opacity="${op}" class="${cls}" />`;
      }
      // Real-time astronomical moon phase in upper-right of the night span
      const mx = x0 + spanW * 0.78;
      const my = padT + 18;
      nightDecorHtml += renderMoonSvg(mx, my, new Date());
      // Subtle diagonal shooting star across wider night spans
      if (spanW >= 110) {
        const shX = x0 + spanW * 0.32;
        const shY = padT + 14;
        const shLen = Math.min(34, spanW * 0.18);
        nightDecorHtml += `
          <g opacity="0.72">
            <line x1="${shX.toFixed(1)}" y1="${shY.toFixed(1)}" x2="${(shX + shLen).toFixed(1)}" y2="${(shY + shLen * 0.42).toFixed(1)}" stroke="url(#${prefix}ShootGrad)" stroke-width="1.3" stroke-linecap="round" />
            <circle cx="${(shX + shLen).toFixed(1)}" cy="${(shY + shLen * 0.42).toFixed(1)}" r="1.5" fill="#f8fafc" />
          </g>
        `;
      }
    });

    const nightBgHtml = `
      <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" rx="10" fill="url(#${prefix}SkyGrad)" />
      ${nightDecorHtml}
    `;

    const gridHtml = [0.25, 0.5, 0.75]
      .map((f) => {
        const gy = (padT + plotH * f).toFixed(1);
        return `<line x1="${padL}" y1="${gy}" x2="${W - padR}" y2="${gy}" stroke="rgba(255,255,255,0.045)" stroke-dasharray="3 4" />`;
      })
      .join("");

    let barsHtml = "";
    const uvCoords = [];

    points.forEach((p, i) => {
      const cx = padL + slotW * (i + 0.5);
      const tVal = p.temp != null ? p.temp : minT;
      const isPeakT = tVal === peakTemp;
      const barH = Math.max(16, ((tVal - minT) / spanT) * (plotH - 6));
      const barY = baseY - barH;
      const grad = isPeakT ? `url(#${prefix}TempBarPeak)` : `url(#${prefix}TempBarGrad)`;
      const stroke = isPeakT ? "rgba(125,211,252,0.85)" : "rgba(56,189,248,0.4)";

      barsHtml += `
        <rect x="${(cx - barW / 2).toFixed(1)}" y="${barY.toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}" rx="6" fill="${grad}" stroke="${stroke}" stroke-width="1" />
        <text x="${cx.toFixed(1)}" y="${(barY - 5).toFixed(1)}" text-anchor="middle" fill="${isPeakT ? "#f8fafc" : "#cbd5e1"}" font-size="${isPeakT ? "11.5" : "10.5"}" font-weight="${isPeakT ? "800" : "600"}">${tVal}°</text>
      `;

      if (i % 2 === 0 || i === n - 1) {
        const lbl = i === 0 ? "Now" : p.hour_label;
        barsHtml += `<text x="${cx.toFixed(1)}" y="${H - 6}" text-anchor="middle" fill="${i === 0 ? "#38bdf8" : "#64748b"}" font-size="10.5" font-weight="${i === 0 ? "700" : "600"}">${lbl}</text>`;
      }

      const uvVal = p.uv != null ? p.uv : 0;
      const uvY = baseY - (uvVal / maxUv) * (plotH * 0.72);
      uvCoords.push([cx, Math.min(baseY - 1, uvY), uvVal]);
    });

    const uvLinePath = smoothSvgPath(uvCoords);
    const uvAreaPath = `${uvLinePath} L${uvCoords[uvCoords.length - 1][0].toFixed(1)},${baseY} L${uvCoords[0][0].toFixed(1)},${baseY} Z`;

    let sunMarkersHtml = "";
    if (sunEvents.length && points[0].time && points[n - 1].time) {
      const tEnd = new Date(points[n - 1].time).getTime() + 3600 * 1000;
      sunEvents.forEach((ev) => {
        const ts = new Date(ev.time).getTime();
        if (Number.isNaN(ts) || ts < tStart || ts > tEnd) return;
        const hrsFromStart = (ts - tStart) / (3600 * 1000);
        const pillW = 68;
        const x = Math.max(padL + pillW / 2 + 2, Math.min(W - padR - pillW / 2 - 2, padL + slotW * (hrsFromStart + 0.5)));
        const isRise = ev.type === "sunrise";
        const col = isRise ? "#fde047" : "#fb923c";
        const pillTop = 2;
        const iconX = x - pillW / 2 + 7;
        const iconY = pillTop + 3.5;
        // Graphical sunrise/sunset half-sun + horizon directly inside SVG pill
        const miniSun = isRise
          ? `<g transform="translate(${iconX.toFixed(1)}, ${iconY.toFixed(1)}) scale(0.54)" stroke="${col}" stroke-width="2.3" stroke-linecap="round" fill="none"><path d="M2 17h20"/><path d="M6 17a6 6 0 0 1 12 0" fill="${col}" fill-opacity="0.35"/><path d="M12 4v4M5 9l2 2M19 9l-2 2"/></g>`
          : `<g transform="translate(${iconX.toFixed(1)}, ${iconY.toFixed(1)}) scale(0.54)" stroke="${col}" stroke-width="2.3" stroke-linecap="round" fill="none"><path d="M2 17h20"/><path d="M6 17a6 6 0 0 1 12 0" fill="${col}" fill-opacity="0.35"/><path d="M12 5v5m-2.5-2 2.5 2.5 2.5-2.5"/></g>`;
        sunMarkersHtml += `
          <line x1="${x.toFixed(1)}" y1="${pillTop + 20}" x2="${x.toFixed(1)}" y2="${baseY}" stroke="${col}" stroke-width="1.4" stroke-dasharray="3 3" stroke-opacity="0.75" />
          <rect x="${(x - pillW / 2).toFixed(1)}" y="${pillTop}" width="${pillW}" height="20" rx="10" fill="rgba(15,23,42,0.94)" stroke="${col}" stroke-width="1.1" />
          ${miniSun}
          <text x="${(x + 8).toFixed(1)}" y="${pillTop + 13.5}" text-anchor="middle" fill="${col}" font-size="10.5" font-weight="700">${ev.label || ""}</text>
        `;
      });
    }

    const uvDots = uvCoords
      .map((c) => {
        const uvVal = c[2];
        if (uvVal < 0.3) return "";
        const fill = uvVal >= 8 ? "#fb7185" : uvVal >= 6 ? "#f97316" : "#fbbf24";
        const isPeak = uvVal === peakUv && peakUv > 0;
        const lbl = Number.isInteger(uvVal) ? String(uvVal) : uvVal.toFixed(1);
        const lblY = Math.min(baseY - 5, c[1] + 15);
        return `
          <circle cx="${c[0].toFixed(1)}" cy="${c[1].toFixed(1)}" r="${isPeak ? "4.6" : "3.5"}" fill="${fill}" stroke="#0b0f17" stroke-width="1.4" />
          <text x="${c[0].toFixed(1)}" y="${lblY.toFixed(1)}" text-anchor="middle" fill="${fill}" stroke="#0b0f17" stroke-width="3.2" paint-order="stroke" font-size="${isPeak ? "11" : "10"}" font-weight="800">${lbl}</text>
        `;
      })
      .join("");

    el.innerHTML = `
      <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">
        <defs>
          <linearGradient id="${prefix}TempBarGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.48" />
            <stop offset="100%" stop-color="#38bdf8" stop-opacity="0.06" />
          </linearGradient>
          <linearGradient id="${prefix}TempBarPeak" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#7dd3fc" stop-opacity="0.68" />
            <stop offset="100%" stop-color="#38bdf8" stop-opacity="0.12" />
          </linearGradient>
          <linearGradient id="${prefix}UvAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#fbbf24" stop-opacity="0.30" />
            <stop offset="100%" stop-color="#fbbf24" stop-opacity="0.0" />
          </linearGradient>
          <linearGradient id="${prefix}SkyGrad" x1="0" y1="0" x2="1" y2="0">
            ${skyStops.join("")}
          </linearGradient>
          <linearGradient id="${prefix}ShootGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#f8fafc" stop-opacity="0" />
            <stop offset="100%" stop-color="#f8fafc" stop-opacity="0.95" />
          </linearGradient>
        </defs>
        ${nightBgHtml}
        ${gridHtml}
        <line x1="${padL}" y1="${baseY}" x2="${W - padR}" y2="${baseY}" stroke="rgba(255,255,255,0.12)" />
        ${barsHtml}
        <path d="${uvAreaPath}" fill="url(#${prefix}UvAreaGrad)" />
        <path d="${uvLinePath}" fill="none" stroke="#fbbf24" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" />
        ${sunMarkersHtml}
        ${uvDots}
      </svg>
    `;
  }

  function renderAroundWeather(data) {
    if (!data) return;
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
            : `<span class="around-fc-dry">${d.label}</span>`;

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

  function escapeHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function commuteTileTheme(route) {
    const defaultPin =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 21s-6-5.2-6-10a6 6 0 1 1 12 0c0 4.8-6 10-6 10z"/><circle cx="12" cy="11" r="2.2"/></svg>';
    const isPhoto = Boolean(route.logo_url);
    const visual = route.logo_url
      ? `<img src="${escapeHtml(route.logo_url)}" alt="${escapeHtml(route.name || "")}" />`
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
      tile.title = `${r.name}${r.distance_mi != null ? ` · ${r.distance_mi} mi` : ""}`;
      const num = r.duration_min != null ? r.duration_min : "--";
      tile.innerHTML = `
        <div class="commute-bg-logo ${theme.isPhoto ? "is-photo" : ""}" style="color:${theme.color}">${theme.svg}</div>
        <div class="commute-tile-time">
          <span class="commute-min-num">${num}</span>
          <span class="commute-min-unit">min</span>
        </div>
      `;
      list.appendChild(tile);
    });
  }

  /* ---------- Offline Banner ---------- */
  function setOnlineState(online) {
    state.wsConnected = online;
    const banner = $("offline-banner");
    const dot = $("hub-conn-dot");
    if (online) {
      state.lastGoodSync = new Date();
      banner.classList.add("hidden");
      if (dot) dot.className = "hub-chip-dot status-dot dot-ok";
    } else {
      const stamp = state.lastGoodSync
        ? state.lastGoodSync.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
        : "--:--";
      $("offline-banner-text").textContent = `Hub Offline — Last Updated ${stamp} · Retrying…`;
      banner.classList.remove("hidden");
      if (dot) dot.className = "hub-chip-dot status-dot dot-danger";
    }
  }

  /* ---------- Render Weather ---------- */
  function renderWeather(data) {
    if (!data) return;
    state.weather = data;
    if ($("weather-location")) $("weather-location").textContent = data.location || "Local";
    if (data.current) {
      $("weather-icon").innerHTML = weatherSvg(data.current.icon);
      $("weather-temp").textContent = `${data.current.temp}${data.units || "°"}`;
      $("weather-desc").textContent = data.current.label || "";
    }
    const strip = $("weather-hourly-strip");
    if (strip) {
      strip.innerHTML = "";
      (data.hourly_steps || []).forEach((h) => {
        const slot = document.createElement("div");
        slot.className = "hourly-slot";
        slot.title = `${h.label} (${h.hour_label}): ${h.label_cond || ""}`;
        slot.innerHTML = `
          <span class="hourly-time">${h.label}</span>
          <span class="hourly-mid">${weatherSvg(h.icon)}<span>${h.temp != null ? `${h.temp}°` : "--"}</span></span>
          ${h.precip_pct >= 20 ? `<span class="hourly-precip">${h.precip_pct}%</span>` : ""}
        `;
        strip.appendChild(slot);
      });
    }
    // Re-render calendar headers & Around tab so both stay in sync with weather/AQI
    if (state.calendar) renderCalendar(state.calendar);
    renderAroundWeather(data);
  }

  /* ---------- Render Markets / Stock Tickers (Today 50/50 View) ---------- */
  function buildSparklineSvg(points, isUp) {
    if (!points || points.length < 2) return "";
    const min = Math.min(...points);
    const max = Math.max(...points);
    const span = max - min || 1;
    const W = 48;
    const H = 18;
    const coords = points
      .map((v, i) => {
        const x = (i / (points.length - 1)) * W;
        const y = H - ((v - min) / span) * (H - 4) - 2;
        return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");
    const stroke = isUp ? "#34d399" : "#fb7185";
    return `<svg class="ticker-spark" viewBox="0 0 ${W} ${H}"><path d="${coords}" fill="none" stroke="${stroke}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  }

  function buildTickerTile(t) {
    const up = t.change > 0;
    const down = t.change < 0;
    const cls = up ? "chg-up" : down ? "chg-down" : "chg-flat";
    const sign = up ? "+" : "";
    const priceStr =
      t.price >= 1000
        ? t.price.toLocaleString(undefined, { maximumFractionDigits: 0 })
        : t.price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const deltaStr = `${sign}${t.change.toFixed(2)}`;
    const pctStr = `${sign}${t.change_pct.toFixed(2)}%`;

    const el = document.createElement("div");
    el.className = "ticker-tile";
    el.title = `${t.name} (${t.symbol}) · Prev Close ${t.prev_close}`;
    el.innerHTML = `
      <div class="ticker-top">
        <span class="ticker-sym">${t.display}</span>
        <span class="ticker-chg ${cls}">${pctStr}</span>
      </div>
      <div class="ticker-mid">
        <div>
          <div class="ticker-price">${priceStr}</div>
          <div class="ticker-delta ${cls}">${deltaStr}</div>
        </div>
        ${buildSparklineSvg(t.sparkline, !down)}
      </div>
    `;
    return el;
  }

  function renderStocks(data) {
    if (!data) return;
    state.stocks = data;

    const badge = $("market-state-badge");
    const railBadge = $("rail-market-state");
    const ms = data.market_state || "Closed";
    const msCls =
      ms === "Open"
        ? "badge badge-ok"
        : ms === "Pre-Market" || ms === "After Hours"
        ? "badge badge-warn"
        : "badge badge-muted";
    if (badge) {
      badge.textContent = ms;
      badge.className = msCls;
    }
    if (railBadge) {
      railBadge.textContent = ms;
      railBadge.className = msCls;
    }
    if ($("markets-sync-label")) {
      $("markets-sync-label").textContent = data.synced_at_utc
        ? `Updated ${fmtTimeShort(data.synced_at_utc)}`
        : "";
    }

    const pinnedGrid = $("stocks-pinned-grid");
    if (pinnedGrid) {
      pinnedGrid.innerHTML = "";
      (data.pinned || []).forEach((t) => pinnedGrid.appendChild(buildTickerTile(t)));
    }

    // Compact right-rail list configured via config/stocks.yaml (rail_symbols)
    const railList = $("rail-markets-list");
    if (railList) {
      const bySym = {};
      [...(data.pinned || []), ...(data.watchlist || [])].forEach((t) => {
        bySym[t.symbol] = t;
      });
      const railOrder =
        Array.isArray(data.rail_symbols) && data.rail_symbols.length
          ? data.rail_symbols
          : (data.pinned || []).slice(0, 5).map((t) => t.symbol);
      railList.innerHTML = "";
      railOrder.forEach((sym) => {
        const t = bySym[sym];
        if (!t) return;
        const up = t.change > 0;
        const down = t.change < 0;
        const cls = up ? "chg-up" : down ? "chg-down" : "chg-flat";
        const sign = up ? "+" : "";
        const priceStr =
          t.price >= 1000
            ? t.price.toLocaleString(undefined, { maximumFractionDigits: 0 })
            : t.price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        const row = document.createElement("div");
        row.className = "rail-ticker-row";
        row.innerHTML = `
          <span class="rail-ticker-sym">${t.display}</span>
          <span class="rail-ticker-price">${priceStr}</span>
          <span class="rail-ticker-pct ${cls}">${sign}${t.change_pct.toFixed(2)}%</span>
        `;
        railList.appendChild(row);
      });
    }

    renderWatchlistPage();
  }

  function renderWatchlistPage() {
    const watchGrid = $("stocks-watchlist-grid");
    const dotsEl = $("stocks-cycle-dots");
    if (!watchGrid || !state.stocks) return;

    const all = state.stocks.watchlist || [];
    const pageSize = 3;
    const totalPages = Math.max(1, Math.ceil(all.length / pageSize));
    state.stocksPage = state.stocksPage % totalPages;

    const slice = all.slice(state.stocksPage * pageSize, (state.stocksPage + 1) * pageSize);
    watchGrid.innerHTML = "";
    slice.forEach((t) => watchGrid.appendChild(buildTickerTile(t)));

    if (dotsEl) {
      dotsEl.innerHTML = "";
      for (let i = 0; i < totalPages; i++) {
        const btn = document.createElement("button");
        btn.className = `cycle-dot ${i === state.stocksPage ? "active" : ""}`;
        btn.setAttribute("aria-label", `Watchlist page ${i + 1}`);
        btn.onclick = () => {
          state.stocksPage = i;
          renderWatchlistPage();
        };
        dotsEl.appendChild(btn);
      }
    }
  }

  /* ---------- Render Family Calendar ---------- */
  function renderCalendar(data) {
    if (!data) return;
    state.calendar = data;

    $("calendar-demo-badge").classList.toggle("hidden", !data.demo_mode);
    $("calendar-sync-label").textContent = data.synced_at_utc
      ? `Synced ${fmtTimeShort(data.synced_at_utc)}`
      : "";

    // Person filter pills
    const filterEl = $("person-filters");
    const people = data.people || [];
    filterEl.innerHTML = "";
    const allBtn = document.createElement("button");
    allBtn.className = `chip ${state.selectedPerson === "ALL" ? "active" : ""}`;
    allBtn.textContent = "All";
    allBtn.onclick = () => {
      state.selectedPerson = "ALL";
      renderCalendar(state.calendar);
    };
    filterEl.appendChild(allBtn);

    people.forEach((p) => {
      const b = document.createElement("button");
      b.className = `chip ${state.selectedPerson === p.name ? "active" : ""}`;
      b.innerHTML = `<span class="chip-dot" style="background:${p.color}"></span>${p.name}`;
      b.onclick = () => {
        state.selectedPerson = p.name;
        renderCalendar(state.calendar);
      };
      filterEl.appendChild(b);
    });

    // Build day columns
    const board = $("calendar-board");
    const layout = $("family-layout");
    const marketsCard = $("today-markets-card");
    const railMarketsCard = $("rail-markets-card");
    const isTodayMode = state.calMode === "today";
    const isThreeDay = state.calMode === "3day";
    const numDays = isTodayMode ? 1 : isThreeDay ? 3 : 5;
    board.classList.toggle("today-only", isTodayMode);
    board.classList.toggle("three-day", isThreeDay);
    if (layout) layout.classList.toggle("is-today-mode", isTodayMode);
    if (marketsCard) marketsCard.classList.toggle("hidden", !isTodayMode);
    if (railMarketsCard) railMarketsCard.classList.toggle("hidden", isTodayMode);
    board.innerHTML = "";

    const today = new Date();
    today.setHours(12, 0, 0, 0);

    const events = (data.events || []).filter((ev) => {
      if (state.selectedPerson === "ALL") return true;
      return (ev.owners || []).some((o) => o.name === state.selectedPerson);
    });

    const dailyByDate = {};
    ((state.weather && state.weather.daily) || []).forEach((w) => {
      dailyByDate[w.date] = w;
    });
    const windUnit = (state.weather && state.weather.wind_units) || "mph";

    for (let i = 0; i < numDays; i++) {
      const d = new Date(today);
      d.setDate(today.getDate() + i);
      const key = localDateKey(d);
      const dayEvents = events.filter((e) => e.date === key);
      const wx = dailyByDate[key];

      let wxHtml = "";
      if (wx) {
        const uvVal = wx.uv_max != null ? Math.round(wx.uv_max) : null;
        const uvCls = uvVal >= 8 ? "uv-very-high" : uvVal >= 6 ? "uv-high" : "";
        const rightMeta =
          wx.precip_pct >= 20
            ? `<span class="day-wx-rain">${wx.precip_pct}%</span>`
            : `<span class="day-wx-cond">${wx.label}</span>`;
        const windText =
          wx.wind_max != null
            ? wx.gust_max != null
              ? `Wind ${wx.wind_max}/${wx.gust_max} ${windUnit}`
              : `Wind ${wx.wind_max} ${windUnit}`
            : "";
        wxHtml = `
          <div class="day-wx" title="${wx.label} · High ${wx.high}° / Low ${wx.low}°">
            <div class="day-wx-row1">
              <span class="day-wx-main">${weatherSvg(wx.icon)}<span>${wx.high}°<span class="day-wx-low">/${wx.low}°</span></span></span>
              ${rightMeta}
            </div>
            <div class="day-wx-row2">
              <span class="${uvCls}">${uvVal != null ? `UV ${uvVal}` : ""}</span>
              <span>${windText}</span>
            </div>
          </div>
        `;
      }

      const col = document.createElement("div");
      col.className = `day-col ${i === 0 ? "is-today" : ""}`;
      const dow = i === 0 ? "Today" : d.toLocaleDateString([], { weekday: "short" });
      const monthDay = d.toLocaleDateString([], { month: "short", day: "numeric" });

      col.innerHTML = `
        <div class="day-header">
          <div class="day-header-top">
            <span class="day-dow">${dow}</span>
            <span class="day-num">${monthDay}</span>
          </div>
          ${wxHtml}
        </div>
        <div class="day-events"></div>
      `;

      const container = col.querySelector(".day-events");
      if (dayEvents.length === 0) {
        container.innerHTML = '<div class="day-empty">No events</div>';
      } else {
        dayEvents.forEach((ev) => {
          const card = document.createElement("div");
          const colors = (ev.owners || []).map((o) => o.color);
          const barBg =
            colors.length > 1
              ? `linear-gradient(180deg, ${colors[0]}, ${colors[1]})`
              : colors[0] || "#38bdf8";

          if (ev.all_day) {
            card.className = "event-card is-all-day";
            const ownerNames = (ev.owners || []).map((o) => o.name).join(", ");
            card.title = `All Day · ${ev.title}${ownerNames ? ` (${ownerNames})` : ""}`;
            const dotsHtml = (ev.owners || [])
              .map((o) => `<span class="owner-dot-xs" style="background:${o.color}" title="${o.name}"></span>`)
              .join("");
            card.innerHTML = `
              <div class="event-bar" style="background:${barBg}"></div>
              <div class="event-title"></div>
              <span class="event-owner-dots">${dotsHtml}</span>
            `;
            card.querySelector(".event-title").textContent = ev.title;
          } else {
            card.className = "event-card";
            const timeText = `${fmtTimeShort(ev.start_iso)} – ${fmtTimeShort(ev.end_iso)}`;
            const ownersHtml = (ev.owners || [])
              .map(
                (o) =>
                  `<span class="owner-tag" style="border:1px solid ${o.color}55;color:${o.color}">${o.name}</span>`
              )
              .join("");

            card.innerHTML = `
              <div class="event-bar" style="background:${barBg}"></div>
              <div class="event-time">${timeText}</div>
              <div class="event-title"></div>
              ${ev.location ? `<div class="event-loc"></div>` : ""}
              <div class="event-owners">${ownersHtml}</div>
            `;
            card.querySelector(".event-title").textContent = ev.title;
            if (ev.location) card.querySelector(".event-loc").textContent = ev.location;
          }
          container.appendChild(card);
        });
      }
      board.appendChild(col);
    }
  }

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
    else if (level <= 2) iconCls += " spin-slow";
    else if (level === 3) iconCls += " spin-med";
    else iconCls += " spin-fast";

    const bars = [1, 2, 3, 4, 5]
      .map((i) => {
        const cls = i <= level ? (isSleep ? "lit-sleep" : "lit") : "";
        return `<span class="speed-bar b${i} ${cls}"></span>`;
      })
      .join("");

    const label = !isOn ? "Off" : (flow === "medium" ? "Med" : flow);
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

  function renderWinix(data) {
    if (!data) return;
    state.winix = data;

    const summaryBadge = $("winix-summary-badge");
    const glanceBadge = $("glance-winix-badge");
    const syncLabel = $("winix-sync-label");
    const errBanner = $("winix-error-banner");
    const grid = $("winix-grid");
    const miniList = $("glance-winix-list");

    syncLabel.textContent = data.synced_at_utc ? `Synced ${fmtTimeShort(data.synced_at_utc)}` : "";

    if (data.error) {
      errBanner.textContent = data.error;
      errBanner.classList.remove("hidden");
    } else {
      errBanner.classList.add("hidden");
    }

    if (!data.configured) {
      summaryBadge.textContent = "Not Configured";
      summaryBadge.className = "badge badge-muted";
      glanceBadge.textContent = "Setup";
      glanceBadge.className = "badge badge-muted";
      grid.innerHTML =
        '<div class="meta-dim">Add <code>WINIX_USERNAME</code> and <code>WINIX_PASSWORD</code> to <code>.env</code> on your Pi to pull live filter life &amp; air quality.</div>';
      miniList.innerHTML = '<div class="meta-dim">Add Winix credentials in .env</div>';
      return;
    }

    const devices = data.devices || [];
    if (devices.length === 0) {
      summaryBadge.textContent = "No Devices";
      summaryBadge.className = "badge badge-muted";
      glanceBadge.textContent = "0 Units";
      glanceBadge.className = "badge badge-muted";
      grid.innerHTML = '<div class="meta-dim">No Winix Smart purifiers found on this account yet.</div>';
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
      const pctText = pct != null ? `${pct}%` : "--";
      const barWidth = pct != null ? `${pct}%` : "0%";
      const hrsText =
        d.filter_hours_used != null
          ? `${d.filter_hours_used.toLocaleString()} / ${(d.filter_max_hours || 6480).toLocaleString()}h`
          : "Hours N/A";
      const modeText = d.power === "off" ? "Off" : (d.mode || "").toUpperCase();
      const fanHtml = buildFanMeterHtml(d);
      const plasmaHtml = buildPlasmaHtml(d);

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
          <span>${d.air_qvalue ? `AQV ${d.air_qvalue}` : modeText}</span>
        </div>
      `;
      card.querySelector(".winix-name").textContent = d.alias || "Winix Purifier";
      card.querySelector(".winix-sub").textContent = d.model || d.device_id || "";
      grid.appendChild(card);

      // Graphical card on main Family page right rail
      const aqKey = (d.air_quality || "unknown").toLowerCase();
      const aqPillCls =
        aqKey === "good" ? "aq-good" : aqKey === "fair" ? "aq-fair" : aqKey === "poor" ? "aq-poor" : "aq-unknown";
      const aqLabel =
        aqKey !== "unknown"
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
      mini.querySelector(".winix-mini-name").textContent = d.alias || "Winix";
      miniList.appendChild(mini);
    });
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
    if (data.error) {
      badge.textContent = "iPad Plug: Error";
      badge.className = "badge badge-warn";
      badge.title = data.error;
    } else if (data.is_on === true) {
      badge.textContent = `iPad Plug: ON${batt}`;
      badge.className = "badge badge-ok";
    } else if (data.is_on === false) {
      badge.textContent = `iPad Plug: OFF${batt}`;
      badge.className = "badge badge-info";
    } else {
      badge.textContent = `iPad Plug: Ready${batt}`;
      badge.className = "badge badge-muted";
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

  /* ---------- API Calls ---------- */
  async function fetchHealth() {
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

  async function initialLoad() {
    await fetchHealth();
    try {
      const [calRes, weatherRes, winixRes, stocksRes, commuteRes, plugRes, pondRes] = await Promise.all([
        fetch("/api/calendar"),
        fetch("/api/weather"),
        fetch("/api/winix"),
        fetch("/api/stocks"),
        fetch("/api/commute"),
        fetch("/api/plug/status"),
        fetch("/api/pond/state"),
      ]);
      if (calRes.ok) renderCalendar(await calRes.json());
      if (weatherRes.ok) renderWeather(await weatherRes.json());
      if (winixRes.ok) renderWinix(await winixRes.json());
      if (stocksRes.ok) renderStocks(await stocksRes.json());
      if (commuteRes.ok) renderCommute(await commuteRes.json());
      if (plugRes.ok) renderPlug(await plugRes.json());
      if (pondRes.ok) renderPondState(await pondRes.json());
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

    ws.onopen = () => {
      wsRetryMs = 1000;
      setOnlineState(true);
      fetchHealth();
    };

    ws.onmessage = (evt) => {
      if (evt.data === "pong") return;
      try {
        const msg = JSON.parse(evt.data);
        if (msg.type === "snapshot" && msg.data) {
          renderCalendar(msg.data.calendar);
          renderWeather(msg.data.weather);
          renderWinix(msg.data.winix);
          renderStocks(msg.data.stocks);
          renderCommute(msg.data.commute);
          renderPlug(msg.data.plug);
          renderPondState(msg.data.pond);
        } else if (msg.type === "calendar_update") {
          renderCalendar(msg.data);
        } else if (msg.type === "weather_update") {
          renderWeather(msg.data);
        } else if (msg.type === "winix_update") {
          renderWinix(msg.data);
        } else if (msg.type === "stocks_update") {
          renderStocks(msg.data);
        } else if (msg.type === "commute_update") {
          renderCommute(msg.data);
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

    const pingTimer = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) ws.send("ping");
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
  function bindEvents() {
    document.querySelectorAll(".tab-btn").forEach((b) => {
      b.addEventListener("click", () => switchTab(b.dataset.tab));
    });

    if ($("family-pond-glance")) $("family-pond-glance").addEventListener("click", () => switchTab("robops"));
    if ($("family-winix-glance")) $("family-winix-glance").addEventListener("click", () => switchTab("robops"));

    $("btn-winix-refresh").addEventListener("click", async () => {
      try {
        const res = await fetch("/api/winix/refresh", { method: "POST" });
        if (res.ok) renderWinix(await res.json());
      } catch {
        setOnlineState(false);
      }
    });

    if ($("btn-plug-on")) {
      $("btn-plug-on").addEventListener("click", async () => {
        try {
          const res = await fetch("/api/plug/on?source=dashboard", { method: "POST" });
          if (res.ok) renderPlug(await res.json());
        } catch {
          setOnlineState(false);
        }
      });
    }
    if ($("btn-plug-off")) {
      $("btn-plug-off").addEventListener("click", async () => {
        try {
          const res = await fetch("/api/plug/off?source=dashboard", { method: "POST" });
          if (res.ok) renderPlug(await res.json());
        } catch {
          setOnlineState(false);
        }
      });
    }

    if ($("btn-commute-refresh")) {
      $("btn-commute-refresh").addEventListener("click", async () => {
        try {
          const res = await fetch("/api/commute/refresh", { method: "POST" });
          if (res.ok) renderCommute(await res.json());
        } catch {
          setOnlineState(false);
        }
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
      $("rail-markets-card").addEventListener("click", () => {
        state.calMode = "today";
        document.querySelectorAll("[data-calmode]").forEach((x) => {
          x.classList.toggle("active", x.dataset.calmode === "today");
        });
        renderCalendar(state.calendar);
      });
    }

    document.querySelectorAll("[data-calmode]").forEach((b) => {
      b.addEventListener("click", () => {
        state.calMode = b.dataset.calmode;
        document.querySelectorAll("[data-calmode]").forEach((x) => x.classList.toggle("active", x === b));
        renderCalendar(state.calendar);
      });
    });

    $("btn-cal-refresh").addEventListener("click", async () => {
      try {
        const res = await fetch("/api/calendar/refresh", { method: "POST" });
        if (res.ok) renderCalendar(await res.json());
      } catch {
        setOnlineState(false);
      }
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
  setInterval(tickClock, 1000);
  setInterval(fetchHealth, 60000);
  setInterval(() => {
    if (state.activeTab === "around") ensureWindyMap(false);
  }, 60 * 60 * 1000); // checks hourly; only actually reloads Windy once every 6 hours
  setInterval(() => {
    if (state.calMode === "today" && state.stocks && (state.stocks.watchlist || []).length > 3) {
      state.stocksPage += 1;
      renderWatchlistPage();
    }
  }, 8000);
  initialLoad();
  connectWebSocket();
})();
