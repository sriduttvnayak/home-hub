import { state, $, fmtTimeShort, fmtEventTimeHtml, localDateKey, weatherSvg, escapeHtml, showTodoBoard } from "./core.js";
import { renderAroundWeather } from "./around.js";
import { pickupHtml } from "./pickup.js";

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
  // Re-render calendar headers; only redraw Around SVG charts when Around is actually visible
  if (state.calendar) renderCalendar(state.calendar);
  if (state.activeTab === "around") renderAroundWeather(data);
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
      <span class="ticker-sym">${escapeHtml(t.display)}</span>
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

const isMarketLive = (data) =>
  Boolean(data && data.market_state === "Open" && ((data.pinned || []).length || (data.watchlist || []).length));

function syncMarketsRail() {
  const isTodayMode = state.calMode === "today";
  const showRail = !isTodayMode && isMarketLive(state.stocks);
  const railMarketsCard = $("rail-markets-card");
  const layout = $("family-layout");
  if (railMarketsCard) railMarketsCard.classList.toggle("hidden", !showRail);
  if (layout) layout.classList.toggle("no-markets-rail", !isTodayMode && !showRail);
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
      : ms === "Pre-Market" || ms === "After Hours" || ms === "Overnight"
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
        <span class="rail-ticker-sym">${escapeHtml(t.display)}</span>
        <span class="rail-ticker-price">${priceStr}</span>
        <span class="rail-ticker-pct ${cls}">${sign}${t.change_pct.toFixed(2)}%</span>
      `;
      railList.appendChild(row);
    });
  }

  syncMarketsRail();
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

/* Destination weather during the event; the server only sends it for places away from home */
function eventWeatherHtml(wx) {
  if (!wx || !wx.temps) return "";
  const parts = [`${wx.temps.join("–")}°`];
  if (wx.rain_pct != null) parts.push(`<span class="day-wx-rain">${wx.icon === "snow" ? "Snow" : "Rain"} ${wx.rain_pct}%</span>`);
  if (wx.uv != null) {
    parts.push(`<span class="${wx.uv >= 8 ? "uv-very-high" : wx.uv >= 6 ? "uv-high" : ""}">UV ${wx.uv}</span>`);
  }
  return `<span class="event-wx" title="${escapeHtml(wx.label)}">(${weatherSvg(wx.icon)}${parts.join(" · ")})</span>`;
}

/* When to set off from home; the server only sends it for upcoming events with an address */
function leaveByHtml(leave, startIso) {
  if (!leave || new Date(startIso) <= new Date()) return "";
  const drive = `${leave.drive_min} min ${leave.live_traffic ? "drive" : "without traffic"}`;
  return `<div class="event-leave">Leave by ${fmtEventTimeHtml(leave.iso)} <span class="event-leave-drive">· ${drive}</span></div>`;
}

/* Called every minute, so reminders arrive, and the pickup card leaves, on time */
let shownPickup = "";
const pickup = { done: [], undo: null, failed: null };
const UNDO_MS = 6000;
const pickupFor = (day) => pickupHtml(day, new Date(), localDateKey(day), pickup);
function refreshPickup() {
  if (state.calendar && pickupFor(new Date()) !== shownPickup) renderCalendar(state.calendar);
}

/* The schedule, and the days checked off on this screen or another one */
function renderPickup(data) {
  if (!data) return;
  Object.assign(pickup, data);
  if (state.calendar) renderCalendar(state.calendar);
}

/* Hides a card at once and leaves an Undo for a few seconds; the card comes back if the hub can't save it */
async function setPickupDone(key, done) {
  const without = pickup.done.filter((d) => d !== key);
  Object.assign(pickup, { undo: done ? key : null, failed: null });
  renderPickup({ done: done ? [...without, key] : without });
  try {
    const res = await fetch(`/api/pickup/${key}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ done }),
    });
    if (!res.ok) throw new Error("not saved");
  } catch {
    Object.assign(pickup, { undo: null, failed: done ? key : null });
    renderPickup({ done: done ? without : [...without, key] });
    return;
  }
  if (done) {
    setTimeout(() => {
      if (pickup.undo !== key) return;
      pickup.undo = null;
      renderCalendar(state.calendar);
    }, UNDO_MS);
  }
}

/* ---------- Render Family Calendar ---------- */
function renderCalendar(data) {
  if (!data) return;
  state.calendar = data;

  $("calendar-demo-badge").classList.toggle("hidden", !data.demo_mode);
  const feedErrors = (data.errors || []).length;
  const feedNote = feedErrors ? ` · ${feedErrors} feed${feedErrors > 1 ? "s" : ""} failing` : "";
  $("calendar-sync-label").textContent = data.synced_at_utc
    ? `Synced ${fmtTimeShort(data.synced_at_utc)}${feedNote}`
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
    b.innerHTML = `<span class="chip-dot" style="background:${escapeHtml(p.color)}"></span>${escapeHtml(p.name)}`;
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
  const isTodayMode = state.calMode === "today";
  const isThreeDay = state.calMode === "3day";
  const numDays = isTodayMode ? 1 : isThreeDay ? 3 : 5;
  board.classList.toggle("today-only", isTodayMode);
  board.classList.toggle("three-day", isThreeDay);
  if (layout) layout.classList.toggle("is-today-mode", isTodayMode);
  showTodoBoard();
  if (marketsCard) marketsCard.classList.toggle("hidden", !isTodayMode);
  syncMarketsRail();
  const events = (data.events || []).filter((ev) => {
    if (state.selectedPerson === "ALL") return true;
    return (ev.owners || []).some((o) => o.name === state.selectedPerson);
  });
  renderDays(board, events, numDays, true);
  shownPickup = pickupFor(new Date());
  renderMemberCalendar();
}

/* A child rarely has a feed of their own, so theirs are the Family calendar's events and any that name them,
   in the title or as the calendar's owner */
function isAbout(ev, name) {
  const owners = (ev.owners || []).map((o) => o.name);
  if (owners.some((o) => o.trim().toLowerCase() === "family")) return true;
  const word = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const named = new RegExp(`(^|[^\\p{L}\\p{N}])${word}(?![\\p{L}\\p{N}])`, "iu");
  return [ev.title || "", ...owners].some((text) => named.test(text));
}

/* The personal page's calendar: that person's next five days */
function renderMemberCalendar() {
  if (!state.calendar || !state.memberName) return;
  renderDays($("member-calendar"), (state.calendar.events || []).filter((ev) => isAbout(ev, state.memberName)), 5);
}

/* One column per day, starting today; the family board also shows trash pickup */
function renderDays(board, events, numDays, withPickup = false) {
  board.innerHTML = "";
  const today = new Date();
  today.setHours(12, 0, 0, 0);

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
      ${withPickup ? pickupFor(d) : ""}
      <div class="day-events"></div>
    `;

    const container = col.querySelector(".day-events");
    if (dayEvents.length === 0) {
      container.innerHTML = '<div class="day-empty">No events</div>';
    } else {
      dayEvents.forEach((ev) => {
        const card = document.createElement("div");
        const colors = (ev.owners || []).map((o) => escapeHtml(o.color));
        const barBg =
          colors.length > 1
            ? `linear-gradient(180deg, ${colors[0]}, ${colors[1]})`
            : colors[0] || "#38bdf8";

        if (ev.all_day) {
          card.className = "event-card is-all-day";
          const ownerNames = (ev.owners || []).map((o) => o.name).join(", ");
          card.title = `All Day · ${ev.title}${ownerNames ? ` (${ownerNames})` : ""}`;
          const dotsHtml = (ev.owners || [])
            .map((o) => `<span class="owner-dot-xs" style="background:${escapeHtml(o.color)}" title="${escapeHtml(o.name)}"></span>`)
            .join("");
          card.innerHTML = `
            <div class="event-bar" style="background:${barBg}"></div>
            <div class="event-title"></div>
            ${eventWeatherHtml(ev.weather)}
            <span class="event-owner-dots">${dotsHtml}</span>
          `;
          card.querySelector(".event-title").textContent = ev.title;
        } else {
          card.className = "event-card";
          const timeHtml = `${fmtEventTimeHtml(ev.start_iso)} – ${fmtEventTimeHtml(ev.end_iso)}`;
          const ownersHtml = (ev.owners || [])
            .map(
              (o) =>
                `<span class="owner-tag" style="border:1px solid ${escapeHtml(o.color)}55;color:${escapeHtml(o.color)}">${escapeHtml(o.name)}</span>`
            )
            .join("");

          card.innerHTML = `
            <div class="event-bar" style="background:${barBg}"></div>
            <div class="event-header">
              <div class="event-time">${timeHtml}</div>
              ${eventWeatherHtml(ev.weather)}
              <div class="event-owners">${ownersHtml}</div>
            </div>
            <div class="event-title"></div>
            ${leaveByHtml(ev.leave_by, ev.start_iso)}
            ${ev.location ? `<div class="event-loc"></div>` : ""}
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

export { renderWeather, renderStocks, renderWatchlistPage, renderCalendar, renderMemberCalendar, refreshPickup, renderPickup, setPickupDone };
