import { $, escapeHtml } from "./core.js";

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
  const minTemp = Math.min(...temps);
  const peakIdx = temps.indexOf(peakTemp);
  const minIdx = temps.indexOf(minTemp);
  const uvs = points.map((p) => (p.uv != null ? p.uv : 0));
  const peakUv = Math.max(...uvs);
  const windUnit = (weatherData && weatherData.wind_units) || "mph";
  const validWinds = points.map((p) => (p.wind != null ? Number(p.wind) : null)).filter((w) => w != null && !Number.isNaN(w));
  const hasWind = validWinds.length >= 2;
  const peakWind = hasWind ? Math.max(...validWinds) : 0;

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
  const padT = 14;
  const padB = 22;
  const plotW = W - padL - padR;
  const plotH = Math.max(60, H - padT - padB);
  const baseY = padT + plotH;

  const minT = Math.min(...temps) - 5;
  const maxT = peakTemp + 3;
  const spanT = Math.max(1, maxT - minT);
  const maxUv = Math.max(5, Math.ceil(peakUv + 1.2));
  const maxWindScale = Math.max(15, Math.ceil(peakWind * 1.2));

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
      const op = k % 3 === 0 ? 0.85 : 0.5;
      nightDecorHtml += `<circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="${r}" fill="#e2e8f0" opacity="${op}" />`;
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

  // Helper to build procedural weather texture clipped inside each temperature bar
  function buildWeatherBarInterior(wxKey, bx, by, bw, bh, idx, precipPct) {
    const cxBar = bx + bw / 2;
    let inner = "";

    if (wxKey === "sun") {
      // Soft diffused sun glow + subtle diagonal sunbeam shafts
      const sunX = bx + bw * 0.72;
      const sunY = by + Math.min(11, bh * 0.22);
      const sunR = Math.max(3.0, Math.min(4.8, bw * 0.20));
      inner += `
        <circle cx="${sunX.toFixed(1)}" cy="${sunY.toFixed(1)}" r="${(sunR * 2.1).toFixed(1)}" fill="#fef08a" opacity="0.11" />
        <circle cx="${sunX.toFixed(1)}" cy="${sunY.toFixed(1)}" r="${sunR.toFixed(1)}" fill="#fef08a" opacity="0.28" />
        <polygon points="${(bx + bw * 0.15).toFixed(1)},${by.toFixed(1)} ${(bx + bw * 0.45).toFixed(1)},${by.toFixed(1)} ${(bx + bw * 0.05).toFixed(1)},${(by + bh).toFixed(1)} ${(bx - bw * 0.2).toFixed(1)},${(by + bh).toFixed(1)}" fill="#fef9c3" opacity="0.09" />
        <polygon points="${(bx + bw * 0.58).toFixed(1)},${by.toFixed(1)} ${(bx + bw * 0.88).toFixed(1)},${by.toFixed(1)} ${(bx + bw * 0.42).toFixed(1)},${(by + bh).toFixed(1)} ${(bx + bw * 0.16).toFixed(1)},${(by + bh).toFixed(1)}" fill="#fde047" opacity="0.11" />
        <polygon points="${(bx + bw * 0.92).toFixed(1)},${(by + bh * 0.12).toFixed(1)} ${(bx + bw * 1.15).toFixed(1)},${(by + bh * 0.12).toFixed(1)} ${(bx + bw * 0.76).toFixed(1)},${(by + bh).toFixed(1)} ${(bx + bw * 0.54).toFixed(1)},${(by + bh).toFixed(1)}" fill="#fef08a" opacity="0.07" />
      `;
    } else if (wxKey === "clear-night") {
      // Faint starry night shimmer inside clear nighttime bars
      const count = Math.max(2, Math.min(5, Math.floor(bh / 16)));
      for (let s = 0; s < count; s++) {
        const h1 = Math.sin((idx + 1) * 17.3 + s * 41.7) * 43758.5453;
        const h2 = Math.sin((idx + 1) * 53.1 + s * 29.3) * 24634.6345;
        const rx = h1 - Math.floor(h1);
        const ry = h2 - Math.floor(h2);
        const sx = bx + 3 + rx * Math.max(2, bw - 6);
        const sy = by + 5 + ry * Math.max(4, bh - 10);
        const r = s === 0 ? 1.1 : 0.75;
        inner += `<circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="${r}" fill="#e2e8f0" opacity="${s === 0 ? "0.34" : "0.20"}" />`;
      }
      if (bh >= 30) {
        const spX = bx + bw * 0.68;
        const spY = by + 8;
        inner += `<path d="M${spX.toFixed(1)} ${(spY - 2.3).toFixed(1)} L${spX.toFixed(1)} ${(spY + 2.3).toFixed(1)} M${(spX - 2.3).toFixed(1)} ${spY.toFixed(1)} L${(spX + 2.3).toFixed(1)} ${spY.toFixed(1)}" stroke="#bfdbfe" stroke-width="0.8" stroke-linecap="round" opacity="0.28" />`;
      }
    } else if (wxKey === "sun-cloud") {
      // Soft golden sun glow + whisper-light cloud puffs
      const sunX = bx + bw * 0.72;
      const sunY = by + Math.min(9, bh * 0.24);
      const sunR = Math.max(2.6, Math.min(4.0, bw * 0.18));
      inner += `
        <circle cx="${sunX.toFixed(1)}" cy="${sunY.toFixed(1)}" r="${(sunR * 1.8).toFixed(1)}" fill="#fde047" opacity="0.11" />
        <circle cx="${sunX.toFixed(1)}" cy="${sunY.toFixed(1)}" r="${sunR.toFixed(1)}" fill="#fef08a" opacity="0.26" />
        <polygon points="${(bx + bw * 0.45).toFixed(1)},${by.toFixed(1)} ${(bx + bw * 0.82).toFixed(1)},${by.toFixed(1)} ${(bx + bw * 0.30).toFixed(1)},${(by + bh * 0.65).toFixed(1)} ${(bx + bw * 0.02).toFixed(1)},${(by + bh * 0.65).toFixed(1)}" fill="#fef08a" opacity="0.08" />
      `;
      const puffs = bh >= 48 ? 2 : 1;
      for (let c = 0; c < puffs; c++) {
        const cyP = by + Math.max(12, bh * (c === 0 ? 0.42 : 0.74));
        const xOff = c % 2 === 0 ? -bw * 0.12 : bw * 0.14;
        const r1 = bw * 0.34;
        const r2 = bw * 0.26;
        inner += `
          <g fill="#f1f5f9" opacity="${c === 0 ? "0.18" : "0.11"}">
            <circle cx="${(cxBar + xOff - r2 * 0.85).toFixed(1)}" cy="${(cyP + 1.5).toFixed(1)}" r="${r2.toFixed(1)}" />
            <circle cx="${(cxBar + xOff).toFixed(1)}" cy="${(cyP - 1.5).toFixed(1)}" r="${r1.toFixed(1)}" />
            <circle cx="${(cxBar + xOff + r2 * 0.9).toFixed(1)}" cy="${(cyP + 1.5).toFixed(1)}" r="${(r2 * 0.92).toFixed(1)}" />
          </g>
        `;
      }
    } else if (wxKey === "night-cloud") {
      // Faint star peek + soft cool moonlit cloud puffs
      inner += `<circle cx="${(bx + bw * 0.74).toFixed(1)}" cy="${(by + 6).toFixed(1)}" r="0.95" fill="#e2e8f0" opacity="0.26" />`;
      const puffs = bh >= 46 ? 2 : 1;
      for (let c = 0; c < puffs; c++) {
        const cyP = by + Math.max(12, bh * (c === 0 ? 0.44 : 0.76));
        const xOff = c % 2 === 0 ? -bw * 0.1 : bw * 0.14;
        const r1 = bw * 0.34;
        const r2 = bw * 0.25;
        inner += `
          <g fill="#cbd5e1" opacity="${c === 0 ? "0.15" : "0.09"}">
            <circle cx="${(cxBar + xOff - r2 * 0.85).toFixed(1)}" cy="${(cyP + 1.5).toFixed(1)}" r="${r2.toFixed(1)}" />
            <circle cx="${(cxBar + xOff).toFixed(1)}" cy="${(cyP - 1.2).toFixed(1)}" r="${r1.toFixed(1)}" />
            <circle cx="${(cxBar + xOff + r2 * 0.9).toFixed(1)}" cy="${(cyP + 1.5).toFixed(1)}" r="${(r2 * 0.9).toFixed(1)}" />
          </g>
        `;
      }
    } else if (wxKey === "cloud") {
      // Soft layered overcast cloud puffs
      const layers = Math.max(2, Math.min(4, Math.floor(bh / 22) + 1));
      for (let c = 0; c < layers; c++) {
        const frac = (c + 0.55) / (layers + 0.25);
        const cyP = by + frac * bh;
        const xOff = (c % 2 === 0 ? -1 : 1) * bw * 0.16;
        const r1 = bw * 0.38;
        const r2 = bw * 0.29;
        const op = (0.19 - c * 0.03).toFixed(2);
        inner += `
          <g fill="#e2e8f0" opacity="${op}">
            <circle cx="${(cxBar + xOff - r2 * 0.9).toFixed(1)}" cy="${(cyP + 1.5).toFixed(1)}" r="${r2.toFixed(1)}" />
            <circle cx="${(cxBar + xOff).toFixed(1)}" cy="${(cyP - 1.8).toFixed(1)}" r="${r1.toFixed(1)}" />
            <circle cx="${(cxBar + xOff + r2 * 0.95).toFixed(1)}" cy="${(cyP + 1.5).toFixed(1)}" r="${(r2 * 0.92).toFixed(1)}" />
          </g>
        `;
      }
    } else if (wxKey === "fog") {
      // Delicate horizontal drifting misty fog ribbons
      const bands = Math.max(3, Math.min(6, Math.floor(bh / 13)));
      const stepY = bh / (bands + 0.6);
      for (let f = 0; f < bands; f++) {
        const fy = by + stepY * (f + 0.55);
        const shift = (f % 2 === 0 ? -2 : 2.5);
        const segW = bw * (f % 3 === 0 ? 0.92 : 0.76);
        const fx = bx + (bw - segW) / 2 + shift;
        const op = (0.22 - (f / bands) * 0.10).toFixed(2);
        const thick = f % 2 === 0 ? 2.2 : 1.5;
        inner += `<path d="M${fx.toFixed(1)} ${fy.toFixed(1)} Q${(fx + segW * 0.35).toFixed(1)} ${(fy - 1.4).toFixed(1)} ${(fx + segW * 0.65).toFixed(1)} ${fy.toFixed(1)} T${(fx + segW).toFixed(1)} ${fy.toFixed(1)}" fill="none" stroke="#f1f5f9" stroke-width="${thick}" stroke-linecap="round" opacity="${op}" />`;
      }
    } else if (wxKey === "rain" || wxKey === "storm") {
      // Subtle cloud cap at top + delicate falling diagonal rain streaks
      const capR = bw * 0.34;
      inner += `
        <g fill="${wxKey === "storm" ? "#818cf8" : "#94a3b8"}" opacity="0.16">
          <circle cx="${(bx + bw * 0.28).toFixed(1)}" cy="${(by + 3).toFixed(1)}" r="${capR.toFixed(1)}" />
          <circle cx="${(bx + bw * 0.72).toFixed(1)}" cy="${(by + 2).toFixed(1)}" r="${(capR * 1.05).toFixed(1)}" />
        </g>
      `;
      const dense = (precipPct || 0) >= 50 || wxKey === "storm";
      const cols = dense ? 3 : 2;
      const rowStep = dense ? 13 : 16;
      const rows = Math.max(2, Math.ceil((bh - 4) / rowStep));
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const xFrac = (c + 0.45 + ((r % 2) * 0.35)) / cols;
          const rx1 = bx + xFrac * bw;
          const ry1 = by + 7 + r * rowStep + ((c % 2) * 3.5);
          const dropLen = dense ? 6.5 : 5.5;
          const rx2 = rx1 - 1.8;
          const ry2 = ry1 + dropLen;
          if (ry1 > by + bh) continue;
          const op = (0.36 - ((ry1 - by) / Math.max(1, bh)) * 0.16).toFixed(2);
          inner += `<line x1="${rx1.toFixed(1)}" y1="${ry1.toFixed(1)}" x2="${rx2.toFixed(1)}" y2="${ry2.toFixed(1)}" stroke="#bae6fd" stroke-width="${dense ? "1.05" : "0.9"}" stroke-linecap="round" opacity="${op}" />`;
        }
      }
      if (wxKey === "storm" && bh >= 26) {
        const lx = cxBar + 1;
        const ly = by + Math.max(10, bh * 0.28);
        const lh = Math.min(20, bh * 0.42);
        inner += `<polyline points="${(lx + 2).toFixed(1)},${ly.toFixed(1)} ${(lx - 2.6).toFixed(1)},${(ly + lh * 0.52).toFixed(1)} ${(lx + 1.2).toFixed(1)},${(ly + lh * 0.52).toFixed(1)} ${(lx - 2.2).toFixed(1)},${(ly + lh).toFixed(1)}" fill="none" stroke="#fde047" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" opacity="0.55" />`;
      }
    } else if (wxKey === "snow") {
      // Subtle drifting snowflakes
      const count = Math.max(3, Math.min(8, Math.floor(bh / 11)));
      for (let f = 0; f < count; f++) {
        const h1 = Math.sin((idx + 2) * 19.7 + f * 37.1) * 43758.5453;
        const h2 = Math.sin((idx + 2) * 61.3 + f * 23.9) * 24634.6345;
        const rx = h1 - Math.floor(h1);
        const ry = h2 - Math.floor(h2);
        const fx = bx + 3 + rx * Math.max(2, bw - 6);
        const fy = by + 5 + ry * Math.max(4, bh - 10);
        const r = f % 3 === 0 ? 1.45 : 1.0;
        inner += `<circle cx="${fx.toFixed(1)}" cy="${fy.toFixed(1)}" r="${r}" fill="#f8fafc" opacity="${(0.42 - ry * 0.18).toFixed(2)}" />`;
      }
    }
    return inner;
  }

  const wxStrokeMap = {
    sun: { normal: "rgba(251,191,36,0.58)", peak: "rgba(254,240,138,0.95)" },
    "clear-night": { normal: "rgba(96,165,250,0.38)", peak: "rgba(147,197,253,0.88)" },
    "sun-cloud": { normal: "rgba(186,230,253,0.48)", peak: "rgba(253,224,71,0.90)" },
    "night-cloud": { normal: "rgba(148,163,184,0.42)", peak: "rgba(203,213,225,0.85)" },
    cloud: { normal: "rgba(148,163,184,0.52)", peak: "rgba(226,232,240,0.90)" },
    fog: { normal: "rgba(203,213,225,0.50)", peak: "rgba(241,245,249,0.90)" },
    rain: { normal: "rgba(56,189,248,0.56)", peak: "rgba(125,211,252,0.95)" },
    snow: { normal: "rgba(186,230,253,0.60)", peak: "rgba(248,250,252,0.95)" },
    storm: { normal: "rgba(129,140,248,0.62)", peak: "rgba(253,224,71,0.95)" },
  };

  let barClipsHtml = "";
  let barsHtml = "";
  const uvCoords = [];
  const windCoords = [];

  points.forEach((p, i) => {
    const cx = padL + slotW * (i + 0.5);
    const tVal = p.temp != null ? p.temp : minTemp;
    const isPeakT = tVal === peakTemp;
    const barH = Math.max(16, ((tVal - minT) / spanT) * (plotH - 6));
    const barY = baseY - barH;
    const barX = cx - barW / 2;

    const barTs = p.time ? new Date(p.time).getTime() : 0;
    const isNight = skyPhaseAt(barTs, p.uv).night;
    const rawIcon = p.icon || (weatherData && weatherData.current && weatherData.current.icon) || "sun";
    let wxKey = rawIcon;
    if (rawIcon === "sun") wxKey = isNight ? "clear-night" : "sun";
    else if (rawIcon === "sun-cloud") wxKey = isNight ? "night-cloud" : "sun-cloud";
    else if (!wxStrokeMap[rawIcon]) wxKey = isNight ? "clear-night" : "cloud";

    const gradId = `${prefix}WxGrad_${wxKey.replace("-", "_")}`;
    const clipId = `${prefix}BarClip_${i}`;
    const st = wxStrokeMap[wxKey] || wxStrokeMap.cloud;
    const stroke = isPeakT ? st.peak : st.normal;
    const strokeW = isPeakT ? "1.35" : "0.75";
    const condLabel = p.label || rawIcon;
    const hrTip = i === 0 ? "Now" : p.hour_label || "";

    barClipsHtml += `<clipPath id="${clipId}"><rect x="${barX.toFixed(1)}" y="${barY.toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}" rx="6" /></clipPath>`;

    // Minimalist pass (#2 & #3): flat bar silhouette + de-duplicated Now / first High / first Low / last / spaced 3h
    const isAnchor = i === 0 || i === n - 1 || i === peakIdx || i === minIdx;
    const nearAnchor =
      Math.abs(i - peakIdx) <= 1 || Math.abs(i - minIdx) <= 1 || i === 1 || i === n - 2;
    const showTempLbl = isAnchor || (i % 3 === 0 && !nearAnchor);
    const tempLblHtml = showTempLbl
      ? `<text x="${cx.toFixed(1)}" y="${(barY - 5).toFixed(1)}" text-anchor="middle" fill="${isPeakT ? "#f8fafc" : "#cbd5e1"}" font-size="${isPeakT ? "11.5" : "10.5"}" font-weight="${isPeakT ? "800" : "600"}">${tVal}°</text>`
      : "";

    barsHtml += `
      <g>
        <title>${escapeHtml(`${hrTip} · ${tVal}° · ${condLabel}${p.wind != null ? ` · Wind ${Math.round(p.wind)} ${windUnit}` : ""}`)}</title>
        <rect x="${barX.toFixed(1)}" y="${barY.toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}" rx="6" fill="url(#${gradId})" stroke="${stroke}" stroke-width="${strokeW}" />
      </g>
      ${tempLblHtml}
    `;

    if (i % 2 === 0 || i === n - 1) {
      const lbl = i === 0 ? "Now" : p.hour_label;
      barsHtml += `<text x="${cx.toFixed(1)}" y="${H - 6}" text-anchor="middle" fill="${i === 0 ? "#38bdf8" : "#64748b"}" font-size="10.5" font-weight="${i === 0 ? "700" : "600"}">${lbl}</text>`;
    }

    const uvVal = p.uv != null ? p.uv : 0;
    const uvY = baseY - (uvVal / maxUv) * (plotH * 0.72);
    uvCoords.push([cx, Math.min(baseY - 1, uvY), uvVal]);

    if (hasWind && p.wind != null && !Number.isNaN(Number(p.wind))) {
      const wVal = Number(p.wind);
      const wY = baseY - (wVal / maxWindScale) * (plotH * 0.68);
      windCoords.push([cx, Math.min(baseY - 2, wY), wVal]);
    }
  });

  const uvLinePath = smoothSvgPath(uvCoords);
  const uvAreaPath = `${uvLinePath} L${uvCoords[uvCoords.length - 1][0].toFixed(1)},${baseY} L${uvCoords[0][0].toFixed(1)},${baseY} Z`;

  let windLayerHtml = "";
  if (windCoords.length >= 2) {
    const windLinePath = smoothSvgPath(windCoords);
    let peakPt = null;
    for (const pt of windCoords) {
      if (!peakPt || pt[2] > peakPt[2]) peakPt = pt;
    }
    let peakWindHtml = "";
    if (peakPt && peakPt[2] > 0) {
      const lbl = `${Math.round(peakPt[2])} ${windUnit}`;
      const px = peakPt[0];
      const py = peakPt[1];
      const lblX = Math.max(padL + 24, Math.min(W - padR - 24, px));
      const lblY = Math.max(padT + 11, py - 8);
      peakWindHtml = `
        <circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="3.8" fill="#2dd4bf" stroke="#0b0f17" stroke-width="1.4" />
        <text x="${lblX.toFixed(1)}" y="${lblY.toFixed(1)}" text-anchor="middle" fill="#2dd4bf" stroke="#0b0f17" stroke-width="3.2" paint-order="stroke" font-size="10.5" font-weight="800">${lbl}</text>
      `;
    }
    windLayerHtml = `
      <path d="${windLinePath}" fill="none" stroke="rgba(11,15,23,0.55)" stroke-width="4" stroke-dasharray="2 4.5" stroke-linecap="round" stroke-linejoin="round" />
      <path d="${windLinePath}" fill="none" stroke="#2dd4bf" stroke-width="2" stroke-dasharray="2 4.5" stroke-linecap="round" stroke-linejoin="round" />
      ${peakWindHtml}
    `;
  }

  const uvDots = uvCoords
    .map((c) => {
      const uvVal = c[2];
      const uvInt = Math.round(uvVal);
      if (uvInt < 1) return "";
      const fill = uvVal >= 8 ? "#fb7185" : uvVal >= 6 ? "#f97316" : "#fbbf24";
      const isPeak = uvVal === peakUv && peakUv > 0;
      const lbl = String(uvInt);
      const lblY = Math.min(baseY - 5, c[1] + 15);
      return `
        <circle cx="${c[0].toFixed(1)}" cy="${c[1].toFixed(1)}" r="${isPeak ? "3.8" : "2.8"}" fill="${fill}" stroke="#0b0f17" stroke-width="1.2" />
        <text x="${c[0].toFixed(1)}" y="${lblY.toFixed(1)}" text-anchor="middle" fill="${fill}" stroke="#0b0f17" stroke-width="3.2" paint-order="stroke" font-size="${isPeak ? "11" : "10"}" font-weight="800">${lbl}</text>
      `;
    })
    .join("");

  // Build UV curve strictly over active daylight spans (trim flat 0 baseline overnight)
  const showUvLayer = peakUv >= 1;
  let uvLayerHtml = "";
  if (showUvLayer) {
    const activeRuns = [];
    let cur = [];
    for (let i = 0; i < uvCoords.length; i++) {
      const hasUv = uvCoords[i][2] >= 0.1;
      const prevHas = i > 0 && uvCoords[i - 1][2] >= 0.1;
      const nextHas = i + 1 < uvCoords.length && uvCoords[i + 1][2] >= 0.1;
      if (hasUv || prevHas || nextHas) {
        cur.push(uvCoords[i]);
      } else if (cur.length) {
        if (cur.length >= 2) activeRuns.push(cur);
        cur = [];
      }
    }
    if (cur.length >= 2) activeRuns.push(cur);

    const uvPathsHtml = activeRuns
      .map((run) => {
        const lineP = smoothSvgPath(run);
        const areaP = `${lineP} L${run[run.length - 1][0].toFixed(1)},${baseY} L${run[0][0].toFixed(1)},${baseY} Z`;
        return `
          <path d="${areaP}" fill="url(#${prefix}UvAreaGrad)" />
          <path d="${lineP}" fill="none" stroke="rgba(11,15,23,0.50)" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" />
          <path d="${lineP}" fill="none" stroke="#fbbf24" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
        `;
      })
      .join("");
    uvLayerHtml = `${uvPathsHtml}${uvDots}`;
  }

  el.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">
      <defs>
        <linearGradient id="${prefix}WxGrad_sun" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#fde047" stop-opacity="0.28" />
          <stop offset="55%" stop-color="#f59e0b" stop-opacity="0.16" />
          <stop offset="100%" stop-color="#ea580c" stop-opacity="0.04" />
        </linearGradient>
        <linearGradient id="${prefix}WxGrad_clear_night" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#3b82f6" stop-opacity="0.20" />
          <stop offset="55%" stop-color="#1e293b" stop-opacity="0.22" />
          <stop offset="100%" stop-color="#0f172a" stop-opacity="0.05" />
        </linearGradient>
        <linearGradient id="${prefix}WxGrad_sun_cloud" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#fcd34d" stop-opacity="0.24" />
          <stop offset="50%" stop-color="#60a5fa" stop-opacity="0.18" />
          <stop offset="100%" stop-color="#38bdf8" stop-opacity="0.04" />
        </linearGradient>
        <linearGradient id="${prefix}WxGrad_night_cloud" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#64748b" stop-opacity="0.24" />
          <stop offset="55%" stop-color="#334155" stop-opacity="0.18" />
          <stop offset="100%" stop-color="#0f172a" stop-opacity="0.05" />
        </linearGradient>
        <linearGradient id="${prefix}WxGrad_cloud" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#94a3b8" stop-opacity="0.26" />
          <stop offset="55%" stop-color="#64748b" stop-opacity="0.18" />
          <stop offset="100%" stop-color="#334155" stop-opacity="0.05" />
        </linearGradient>
        <linearGradient id="${prefix}WxGrad_fog" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#cbd5e1" stop-opacity="0.24" />
          <stop offset="55%" stop-color="#94a3b8" stop-opacity="0.16" />
          <stop offset="100%" stop-color="#64748b" stop-opacity="0.05" />
        </linearGradient>
        <linearGradient id="${prefix}WxGrad_rain" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.26" />
          <stop offset="55%" stop-color="#1d4ed8" stop-opacity="0.20" />
          <stop offset="100%" stop-color="#0f172a" stop-opacity="0.05" />
        </linearGradient>
        <linearGradient id="${prefix}WxGrad_snow" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#e0f2fe" stop-opacity="0.26" />
          <stop offset="55%" stop-color="#7dd3fc" stop-opacity="0.16" />
          <stop offset="100%" stop-color="#38bdf8" stop-opacity="0.04" />
        </linearGradient>
        <linearGradient id="${prefix}WxGrad_storm" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#6366f1" stop-opacity="0.28" />
          <stop offset="55%" stop-color="#312e81" stop-opacity="0.22" />
          <stop offset="100%" stop-color="#0f172a" stop-opacity="0.06" />
        </linearGradient>
        <linearGradient id="${prefix}UvAreaGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#fbbf24" stop-opacity="0.24" />
          <stop offset="100%" stop-color="#fbbf24" stop-opacity="0.0" />
        </linearGradient>
        <linearGradient id="${prefix}SkyGrad" x1="0" y1="0" x2="1" y2="0">
          ${skyStops.join("")}
        </linearGradient>
        <linearGradient id="${prefix}ShootGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#f8fafc" stop-opacity="0" />
          <stop offset="100%" stop-color="#f8fafc" stop-opacity="0.95" />
        </linearGradient>
        ${barClipsHtml}
      </defs>
      ${nightBgHtml}
      ${gridHtml}
      <line x1="${padL}" y1="${baseY}" x2="${W - padR}" y2="${baseY}" stroke="rgba(255,255,255,0.12)" />
      ${barsHtml}
      ${uvLayerHtml}
      ${windLayerHtml}
    </svg>
  `;
}

export { smoothSvgPath, sunIconSvg, getMoonPhaseInfo, renderMoonSvg, renderUvTempChart };
