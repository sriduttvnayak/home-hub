import { state, $, fmtTimeShort, fmtRelativeAge, fmtUptime } from "./core.js";

/* ---------- Ops-Center · Home Devices, grouped by type ---------- */
const GROUP_TITLES = {
  network: "Wi-Fi & Internet",
  plugs: "Plugs & Lights",
  cameras: "Cameras",
  speakers: "Speakers & Displays",
  air: "Air & Cleaning",
  phones: "Phones & Computers",
  other: "Other",
};

function make(tag, className, text) {
  const el = document.createElement(tag);
  el.className = className;
  if (text != null) el.textContent = text; // names come from the devices themselves, so never as HTML
  return el;
}

function statusText(d) {
  if (!d.online) return d.last_seen_utc ? `Offline · ${fmtRelativeAge((Date.now() - Date.parse(d.last_seen_utc)) / 1000)}` : "Offline";
  if (d.is_on != null) return d.is_on ? "On" : "Off";
  return d.detail || "Online";
}

function deviceRow(d) {
  const row = make("div", "device-row");
  row.title = [d.mac, d.ip].filter(Boolean).join(" · ");
  row.append(
    make("span", `status-dot ${d.online ? "dot-ok" : "dot-muted"}`),
    make("span", "device-name", d.name),
    // Two devices from one maker look the same until they are named, so show the end of the MAC
    make("span", "device-id", d.named ? "" : d.mac.slice(-5)),
    make("span", `device-status${d.online && d.is_on ? " is-on" : ""}`, statusText(d)),
  );
  return row;
}

function renderDevices(data) {
  if (!data) return;
  state.devices = data;
  document.querySelector('[data-ops="house"]').classList.toggle("hidden", !data.house);
  if (!data.house && state.opsSection === "house") showOpsSection("devices");
  const badge = $("devices-badge"), grid = $("devices-grid"), devices = data.devices || [];
  const online = devices.filter((d) => d.online).length;
  $("devices-sync").textContent = data.synced_at_utc ? `Checked ${fmtTimeShort(data.synced_at_utc)}` : "";
  badge.textContent = !data.configured ? "Not configured" : data.error ? "Check failed" : devices.length ? `${online} of ${devices.length} online` : "Checking…";
  badge.className = `badge ${data.error ? "badge-warn" : devices.length ? "badge-ok" : "badge-muted"}`;

  const net = data.internet;
  $("internet-badge").classList.toggle("hidden", !net);
  if (net) {
    $("internet-badge").textContent = net.online ? "Internet OK" : "Internet down";
    $("internet-badge").className = `badge ${net.online ? "badge-ok" : "badge-danger"}`;
    $("internet-badge").title = `Router up ${fmtUptime(net.uptime_s)}`;
  }

  grid.replaceChildren(...Object.entries(GROUP_TITLES).flatMap(([group, title]) => {
    const rows = devices.filter((d) => d.group === group);
    if (!rows.length) return [];
    const box = make("section", "device-group"), head = make("div", "device-group-head");
    head.append(make("h3", "device-group-title", title), make("span", "meta-dim", `${rows.filter((d) => d.online).length}/${rows.length}`));
    box.append(head, ...rows.map(deviceRow));
    return [box];
  }));
  syncHouse();
}

/* ---------- Ops-Center · House in 3D ---------- */
let house = null, opening = false;

function showDevice(d) {
  const place = state.devices.house.rooms.find((r) => r.id === d.room);
  $("house-info").textContent = [d.name, place && place.name, statusText(d), d.mac, d.ip].filter(Boolean).join(" · ");
}

/** The labels in the 3D view are off until asked for. */
function toggleHouseLabels() {
  const shown = $("house-view").classList.toggle("show-labels");
  $("house-names").textContent = shown ? "Hide labels" : "Show labels";
  $("house-names").setAttribute("aria-pressed", String(shown));
  $("house-info").textContent = shown ? "Drag to turn the house. Tap a label for details." : "Drag to turn the house.";
}

function updateHouseAnimateButton() {
  const btn = $("house-animate");
  if (!btn) return;
  btn.textContent = state.houseAnimate ? "■ Stop" : "▶ Animate";
  btn.classList.toggle("active", state.houseAnimate);
  btn.setAttribute("aria-pressed", String(state.houseAnimate));
}

/** Animations in the 3D house stay off by default so the iPad GPU idles at zero power once shadows finish. */
function toggleHouseAnimate() {
  state.houseAnimate = !state.houseAnimate;
  updateHouseAnimateButton();
  if (house && house.setAnimated) house.setAnimated(state.houseAnimate);
}

/** The 3D view exists only while it is on screen, so its graphics memory is free the rest of the time. */
async function syncHouse() {
  const awake = () => $("night-overlay").classList.contains("hidden"); // never draw behind the black night screen
  const wanted = () => awake() && state.activeTab === "robops" && state.opsSection === "house" && Boolean(state.devices && state.devices.house);
  if (!wanted()) {
    if (house) house.dispose();
    house = null;
    if (state.houseAnimate) {
      state.houseAnimate = false;
      updateHouseAnimateButton();
    }
    return;
  }
  if (!house && !opening) {
    opening = true;
    try {
      const { createHouse } = await import("./house3d.js");
      if (wanted()) house = createHouse($("house-view"), showDevice);
    } catch {
      $("house-info").textContent = "The 3D view could not start on this device.";
    } finally {
      opening = false;
    }
  }
  if (house && wanted()) {
    if (house.setAnimated) house.setAnimated(state.houseAnimate);
    house.show(state.devices.house, state.devices.devices);
  }
}

/** Ops-Center shows one section at a time: "devices", "house" or "pond". */
function showOpsSection(section) {
  state.opsSection = section;
  document.querySelectorAll("[data-ops]").forEach((b) => {
    const active = b.dataset.ops === section;
    b.classList.toggle("active", active);
    b.setAttribute("aria-pressed", String(active));
  });
  $("ops-devices").classList.toggle("hidden", section !== "devices");
  $("ops-house").classList.toggle("hidden", section !== "house");
  $("ops-pond").classList.toggle("hidden", section !== "pond");
  syncHouse();
}

export { renderDevices, showOpsSection, syncHouse, toggleHouseLabels, toggleHouseAnimate, updateHouseAnimateButton };
