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
    stocksPage: 0,
    pond: null,
    history: [],
    health: null,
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
    $("view-robops").classList.toggle("active", tab === "robops");
    if (tab === "robops") {
      fetchHistory();
    }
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
    // Re-render calendar headers so each day column shows its live forecast, UV & Wind/Gust
    if (state.calendar) renderCalendar(state.calendar);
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

    // Compact 5-day right rail list: Core Indices & ETFs
    const railList = $("rail-markets-list");
    if (railList) {
      const bySym = {};
      [...(data.pinned || []), ...(data.watchlist || [])].forEach((t) => {
        bySym[t.symbol] = t;
      });
      const railOrder = ["^IXIC", "^DJI", "^GSPC", "VTI", "VXUS"];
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

      // Detailed card in RobOps tab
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

  /* ---------- Render Pond State & Health ---------- */
  function renderPondState(data) {
    if (!data) return;
    state.pond = data;

    const eff = data.effective_status || "no_data";
    const statusMap = {
      online: { text: "Online", cls: "badge-ok", dot: "dot-ok" },
      stale: { text: "Stale (>30m)", cls: "badge-warn", dot: "dot-warn" },
      safe_mode: { text: "Safe Mode", cls: "badge-warn", dot: "dot-warn" },
      offline: { text: "Offline", cls: "badge-danger", dot: "dot-danger" },
      no_data: { text: "Waiting for Data", cls: "badge-muted", dot: "dot-muted" },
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

    // Fault separation (PRD-01): hardware faults -> Maintenance badge, never false water alarm
    const faults = (data.telemetry && data.telemetry.sensor_fault_flags) || [];
    const faultBanner = $("pond-fault-banner");
    if (faults.length > 0) {
      $("pond-fault-list").textContent = faults.join(", ");
      faultBanner.classList.remove("hidden");
    } else {
      faultBanner.classList.add("hidden");
    }

    const alertState = (data.telemetry && data.telemetry.alert_state) || "OK";
    const waterBadge = $("pond-water-alert-badge");
    if (data.telemetry) {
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

    // Tab status dot reflects worst state
    const tabDot = $("robops-tab-dot");
    if (eff === "offline" || alertState === "CRITICAL") {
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
      el.innerHTML = '<div class="chart-empty">Need ≥2 readings for trend chart</div>';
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
      const [calRes, weatherRes, winixRes, stocksRes, pondRes] = await Promise.all([
        fetch("/api/calendar"),
        fetch("/api/weather"),
        fetch("/api/winix"),
        fetch("/api/stocks"),
        fetch("/api/pond/state"),
      ]);
      if (calRes.ok) renderCalendar(await calRes.json());
      if (weatherRes.ok) renderWeather(await weatherRes.json());
      if (winixRes.ok) renderWinix(await winixRes.json());
      if (stocksRes.ok) renderStocks(await stocksRes.json());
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
          renderPondState(msg.data.pond);
        } else if (msg.type === "calendar_update") {
          renderCalendar(msg.data);
        } else if (msg.type === "weather_update") {
          renderWeather(msg.data);
        } else if (msg.type === "winix_update") {
          renderWinix(msg.data);
        } else if (msg.type === "stocks_update") {
          renderStocks(msg.data);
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
  }

  /* ---------- Boot ---------- */
  bindEvents();
  tickClock();
  setInterval(tickClock, 1000);
  setInterval(fetchHealth, 30000);
  setInterval(() => {
    if (state.calMode === "today" && state.stocks && (state.stocks.watchlist || []).length > 3) {
      state.stocksPage += 1;
      renderWatchlistPage();
    }
  }, 8000);
  initialLoad();
  connectWebSocket();
})();
