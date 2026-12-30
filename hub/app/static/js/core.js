import { ensureWindyMap, unloadWindyMap, syncWindyVisibility, maybeRefreshCommuteOnTab, renderAroundWeather, renderCommute } from "./around.js";
import { fetchHistory, reportScreen } from "./app.js";
import { syncHouse } from "./devices.js";

const state = {
  activeTab: "family",
  opsSection: "house", // what Ops-Center shows: a data-ops from its switch; "devices" where there is no house.yaml
  calMode: "3day",
  familyView: "home", // what the Family tab shows: a data-view from the sidebar
  memberName: "", // whose personal page it is
  selectedPerson: "ALL",
  historyHours: 24,
  calendar: null,
  weather: null,
  winix: null,
  stocks: null,
  devices: null,
  commute: null,
  windyOverlay: "wind",
  windyPlaying: false,
  windyLoaded: false,
  windyLoadedAt: 0,
  houseAnimate: false,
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

function fmtEventTimeHtml(iso) {
  if (!iso) return "--";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "--";
  const h24 = d.getHours();
  const m = d.getMinutes();
  const h12 = h24 % 12 || 12;
  const ampm = h24 >= 12 ? "PM" : "AM";
  const timePart = m === 0 ? `${h12}` : `${h12}:${String(m).padStart(2, "0")}`;
  return `${timePart}<sup class="event-ampm">${ampm}</sup>`;
}

function fmtRelativeAge(ageSeconds) {
  if (ageSeconds == null || Number.isNaN(Number(ageSeconds))) return "No data";
  const s = Math.max(0, Math.floor(Number(ageSeconds)));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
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
    moon: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8Z"/></svg>',
    snow: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2v20M3.3 7l17.4 10M20.7 7 3.3 17M9.5 3.5 12 6l2.5-2.5M9.5 20.5 12 18l2.5 2.5"/></svg>',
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
  const wasNight = !$("night-overlay").classList.contains("hidden");
  $("night-overlay").classList.toggle("hidden", !shouldShowNight);
  if (wasNight !== shouldShowNight) {
    syncHouse();
    reportScreen();
  }
  if (shouldShowNight && state.windyLoaded) unloadWindyMap();
  // Bring the map back once the screen is really awake (not for a 15s peek during the night window),
  // and unload it automatically once a past gusty hour expires
  if (!shouldShowNight && !inNightWindow && state.activeTab === "around") {
    if (!state.windyLoaded) ensureWindyMap();
    else syncWindyVisibility();
  }
}

/* ---------- Tab Switching (<150ms instant DOM toggle) ---------- */
/* Views of the personal page; every other sidebar view belongs to the family */
const MEMBER_VIEWS = { // sidebar view: id of the section it shows
  "routines": "member-view",
  "member-tasks": "member-tasks",
  "member-calendar": "member-calendar",
};
const isMemberOpen = () => state.familyView in MEMBER_VIEWS;

/* The quadrant is a column of the Today schedule and also the whole Tasks view */
function showTodoBoard() {
  $("todo-board").classList.toggle("hidden", state.familyView !== "tasks" && state.calMode !== "today");
}

/* Open one of the sidebar's views, from any tab */
function setFamilyView(view) {
  if (state.activeTab !== "family") switchTab("family");
  state.familyView = view;
  paintFamilyView();
}

function paintFamilyView() {
  const view = state.familyView;
  const open = isMemberOpen();
  $("member-tab").classList.toggle("active", open);
  $("member-tab").setAttribute("aria-pressed", String(open));
  Object.entries(MEMBER_VIEWS).forEach(([name, id]) => $(id).classList.toggle("hidden", name !== view));
  $("family-layout").classList.toggle("hidden", open);
  $("family-layout").classList.toggle("is-tasks", view === "tasks");
  $("view-family").classList.toggle("no-schedule", view !== "home");
  showTodoBoard();
  document.querySelectorAll(".side-btn").forEach((b) => {
    const active = state.activeTab === "family" && b.dataset.view === view;
    b.classList.toggle("hidden", (b.dataset.page === "member") !== open);
    b.classList.toggle("active", active);
    if (active) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  });
}

function switchTab(tab) {
  state.activeTab = tab;
  state.familyView = "home"; // Family always opens on the schedule
  paintFamilyView();
  document.querySelectorAll(".tab-btn[data-tab]").forEach((b) => {
    const active = b.dataset.tab === tab;
    b.classList.toggle("active", active);
    b.setAttribute("aria-selected", String(active));
  });
  $("view-family").classList.toggle("active", tab === "family");
  if ($("view-around")) $("view-around").classList.toggle("active", tab === "around");
  $("view-robops").classList.toggle("active", tab === "robops");
  if (tab !== "around" && state.windyLoaded) {
    unloadWindyMap();
  }
  syncHouse();
  if (tab === "robops") {
    fetchHistory();
  } else if (tab === "around") {
    ensureWindyMap();
    maybeRefreshCommuteOnTab();
    requestAnimationFrame(() => {
      if (state.weather) renderAroundWeather(state.weather);
      if (state.commute) renderCommute(state.commute);
    });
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

export {
  state, $, fmtTimeShort, fmtEventTimeHtml, fmtRelativeAge, fmtUptime,
  localDateKey, weatherSvg, escapeHtml, tickClock, switchTab, setFamilyView, isMemberOpen, showTodoBoard, setOnlineState,
};
