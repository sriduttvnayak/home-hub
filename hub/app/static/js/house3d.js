/* The 3D house in Ops-Center: rooms seen from above with the walls cut low, and the devices standing in them.
   Draws only when something changed or a finger turns the house, so it costs no power while it is just shown. */
import { THREE, group } from "./routine-basics.js";

const WALL_H = 3.2, WALL_W = 0.35; // feet, like every size here
const FLOORS = {
  bedroom: "#b98d62", office: "#b98d62", living: "#c39a6b", dining: "#c39a6b", kitchen: "#c39a6b", hall: "#b58a5f",
  bath: "#9fb9c9", garage: "#7d838f", closet: "#8d7257",
};
const LOOK = {
  network: "#f4f6fb", speakers: "#8b93a7", plugs: "#ffffff", cameras: "#2b3245", purifier: "#dfe6f2",
  vacuum: "#39415a", thermostat: "#ffffff", air: "#dfe6f2", phones: "#4f7cff", other: "#a78bfa",
};

const SILL_H = 1.2; // windows start here and reach the top of the cut walls
const TRACK_H = 0.15; // a sliding glass door is glass from its floor track up
const GLASS = new THREE.MeshStandardMaterial({ color: "#8fd3ff", emissive: "#4fa8e8", emissiveIntensity: 0.45, transparent: true, opacity: 0.55, roughness: 0.2 });

const materials = new Map();
function paint(color, glow = 0) {
  const key = `${color}${glow}`;
  if (!materials.has(key)) materials.set(key, new THREE.MeshStandardMaterial({ color, roughness: 0.8, emissive: color, emissiveIntensity: glow }));
  return materials.get(key);
}

function solid(geometry, color, x, y, z, glow) {
  const mesh = new THREE.Mesh(geometry, paint(color, glow));
  mesh.position.set(x, y, z);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
/** A box standing on height `y`, centered on x and z. */
const box = (w, h, d, color, x, z, y = 0) => solid(new THREE.BoxGeometry(w, h, d), color, x, y + h / 2, z);
const tube = (r, h, color, x, z, y = 0, glow = 0) => solid(new THREE.CylinderGeometry(r, r, h, 28), color, x, y + h / 2, z, glow);

/** Wall pieces as [left, top, right, bottom]: shared edges only once, with the doors cut out. */
function wallPieces(rooms, doors) {
  const lines = new Map();
  const add = (kind, at, from, to) => {
    const key = `${kind}${at.toFixed(2)}`;
    if (!lines.has(key)) lines.set(key, { kind, at, spans: [], gaps: [] });
    return lines.get(key);
  };
  for (const { rect: [x, y, w, d], open } of rooms) {
    if (open) continue;
    for (const at of [y, y + d]) add("h", at).spans.push([x, x + w]);
    for (const at of [x, x + w]) add("v", at).spans.push([y, y + d]);
  }
  for (const [x1, y1, x2, y2] of doors) {
    const flat = Math.abs(y1 - y2) < 0.01;
    const line = lines.get(`${flat ? "h" : "v"}${(flat ? y1 : x1).toFixed(2)}`);
    if (line) line.gaps.push(flat ? [Math.min(x1, x2), Math.max(x1, x2)] : [Math.min(y1, y2), Math.max(y1, y2)]);
  }
  const out = [];
  for (const { kind, at, spans, gaps } of lines.values()) {
    const joined = [];
    for (const [from, to] of spans.sort((a, b) => a[0] - b[0])) {
      const last = joined[joined.length - 1];
      if (last && from <= last[1] + 0.01) last[1] = Math.max(last[1], to);
      else joined.push([from, to]);
    }
    let left = joined;
    for (const [from, to] of gaps) {
      left = left.flatMap(([a, b]) => (to <= a || from >= b ? [[a, b]] : [[a, from], [to, b]].filter(([p, q]) => q - p > 0.05)));
    }
    for (const [a, b] of left) out.push(kind === "h" ? [a, at, b, at] : [at, a, at, b]);
  }
  return out;
}

/** Single pieces that house.yaml can place itself, centered, with their back toward the top of the plan. */
const ITEMS = {
  desk: () => [box(5.4, 0.2, 2.3, "#8a6a4a", 0, 0, 2.3), box(0.2, 2.3, 2.1, "#5e452e", -2.5, 0), box(0.2, 2.3, 2.1, "#5e452e", 2.5, 0),
    box(2.4, 1.4, 0.15, "#10131c", 0, -0.5, 2.9), box(0.5, 0.4, 0.4, "#2c3446", 0, -0.5, 2.5), box(1.5, 0.05, 0.5, "#e9eef4", 0, 0.5, 2.5),
    tube(0.8, 0.15, "#2c3446", 0, 2.6), tube(0.15, 1.4, "#2c3446", 0, 2.6), box(1.6, 0.3, 1.6, "#56638c", 0, 2.6, 1.4), box(1.6, 1.8, 0.25, "#56638c", 0, 3.3, 1.7)],
  "sofa-set": () => [box(9, 0.06, 7, "#56638c", 0, 0), box(6.6, 1.3, 2.8, "#8e9bb8", 0, 3.8), box(6.6, 1.3, 0.8, "#7b88a6", 0, 4.8, 1.3),
    box(3.4, 1.2, 1.8, "#6f5238", 0, 0.2)],
  "fireplace-console": () => [box(3.6, 2.2, 1.5, "#8a6a4a", -3.7, 0), box(3.6, 2.2, 1.5, "#8a6a4a", 3.7, 0), box(3.8, 3, 1.4, "#d9d4ca", 0, 0),
    box(11.2, 0.15, 1.7, "#5e452e", 0, 0, 3), box(2.6, 1.7, 0.1, "#10131c", 0, 0.72, 0.4),
    ...[[-0.7, 0.7], [0, 1.1], [0.7, 0.8]].map(([x, h]) => tube(0.22, h, "#ff9a3c", x, 0.85, 0.5, 1.2))],
  bed: () => [box(5.2, 1.3, 6.6, "#8a6a4a", 0, 0), box(5, 0.6, 6.2, "#f3f0ea", 0, 0.1, 1.3), box(5.05, 0.25, 4, "#7f9fd8", 0, 1.2, 1.75),
    box(1.9, 0.4, 1.2, "#ffffff", -1.2, -2.2, 1.9), box(1.9, 0.4, 1.2, "#ffffff", 1.2, -2.2, 1.9), box(5.4, 3, 0.3, "#6f5238", 0, -3.4)],
  "twin-bed": () => [box(3.4, 1.3, 6.5, "#8a6a4a", 0, 0), box(3.2, 0.6, 6.2, "#f3f0ea", 0, 0.1, 1.3), box(3.25, 0.25, 4, "#7f9fd8", 0, 1.1, 1.75),
    box(1.9, 0.4, 1.2, "#ffffff", 0, -2.2, 1.9), box(3.5, 2.8, 0.25, "#6f5238", 0, -3.2)],
};
const placed = (parts, x, z, turn = 0) => group(parts, { pos: [x, 0, z], rot: [0, (-turn * Math.PI) / 180, 0] });

/** Simple furniture, so a room is recognized at a glance. Sizes adapt to the room; positions are from its center. */
function furniture(kind, w, d) {
  if (kind === "bedroom") return [placed(ITEMS.bed(), 0, -d / 2 + 3.9)];
  if (kind === "office") return [placed(ITEMS.desk(), 0, -d / 2 + 1.7)];
  if (kind === "bath") {
    return [box(2.4, 1.6, d - 0.8, "#f7fafc", -w / 2 + 1.6, 0), box(1.8, 0.1, d - 1.6, "#7ecbf0", -w / 2 + 1.6, 0, 1.6),
      box(1.8, 2.6, 1.5, "#e9eef4", w / 2 - 1.6, d / 2 - 1.2), tube(0.65, 1.3, "#ffffff", 0.2, d / 2 - 1.5)];
  }
  if (kind === "living") return [placed(ITEMS["sofa-set"](), 0, d / 2 - 6.8)];
  if (kind === "dining") {
    return [box(5, 0.3, 3.2, "#7a5a3c", 0, 0, 2.1), box(0.6, 2.1, 0.6, "#5e452e", 0, 0),
      ...[[-1.4, -2.4], [1.4, -2.4], [-1.4, 2.4], [1.4, 2.4]].map(([x, z]) => box(1.2, 1.5, 1.2, "#a27b55", x, z))];
  }
  if (kind === "kitchen") {
    return [box(1.9, 2.8, d - 4.5, "#e8e4dc", -w / 2 + 1.3, 0.6), box(2, 0.15, d - 4.4, "#4a5163", -w / 2 + 1.3, 0.6, 2.8),
      box(2.3, 4.2, 2.4, "#cdd3dc", -w / 2 + 1.5, -d / 2 + 2), box(1.9, 2.8, d - 7.5, "#e8e4dc", w / 2 - 1.3, -1), box(2, 0.15, d - 7.4, "#4a5163", w / 2 - 1.3, -1, 2.8)];
  }
  if (kind === "garage") {
    const wheels = [[-2.7, -4.6], [2.7, -4.6], [-2.7, 4.6], [2.7, 4.6]].map(([x, z]) => {
      const wheel = tube(1.05, 0.7, "#1b1e27", x, z);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.y = 1.05;
      return wheel;
    });
    return [box(5.8, 1.9, 14, "#c8505a", 0, 0, 0.9), box(5, 1.5, 7, "#2c3446", 0, 0.8, 2.8), ...wheels];
  }
  return [];
}

function deviceModel(d) {
  const kind = d.kind || d.group, color = d.online ? LOOK[kind] || LOOK.other : "#5a6072";
  const ring = tube(1.25, 0.08, d.online ? "#34d399" : "#6b7280", 0, 0, 0.02, d.online ? 0.7 : 0);
  if (kind === "vacuum") return [ring, tube(1, 0.6, color, 0, 0, 0.1), tube(0.35, 0.15, "#7dd3fc", 0, 0, 0.7, 0.6)];
  if (kind === "thermostat") return [ring, tube(0.12, 2.6, "#8b93a7", 0, 0, 0.1), box(1.5, 1, 0.25, color, 0, 0, 2.5), box(1.2, 0.7, 0.05, "#1d4ed8", 0, 0.15, 2.65)];
  if (kind === "purifier" || kind === "air") return [ring, tube(0.75, 3.4, color, 0, 0, 0.1), tube(0.6, 0.12, d.online ? "#7dd3fc" : "#3a4152", 0, 0, 3.5, 0.6)];
  const stand = tube(0.7, 2.1, "#6f5238", 0, 0, 0.1), top = 2.2;
  if (d.group === "network") return [ring, stand, tube(0.6, 0.9, color, 0, 0, top)];
  if (d.group === "speakers") return [ring, stand, tube(0.65, 0.45, color, 0, 0, top)];
  if (d.group === "cameras") return [ring, stand, tube(0.2, 0.5, "#cfd6e4", 0, 0, top), solid(new THREE.SphereGeometry(0.5, 20, 14), color, 0, top + 0.9, 0),
    box(0.5, 0.5, 0.5, "#cfd6e4", 0, 0.45, top + 0.65), box(0.3, 0.3, 0.1, "#38bdf8", 0, 0.75, top + 0.75)]; // the lens
  if (d.group === "phones") return [ring, stand, box(1.1, 0.12, 0.7, color, 0, 0, top)];
  if (d.group === "plugs") return [ring, stand, solid(new THREE.SphereGeometry(0.6, 20, 14), d.is_on ? "#ffd24a" : color, 0, top + 0.6, 0, d.is_on ? 1.4 : 0)];
  return [ring, stand, box(0.9, 0.9, 0.9, color, 0, 0, top)];
}

/** Where a room's devices stand: at their own spot, or spread along the walls. */
function spots(room, devices) {
  const [x, y, w, d] = room.rect, inset = Math.min(1.9, w / 3, d / 3);
  const iw = w - 2 * inset, id = d - 2 * inset, loop = 2 * (iw + id), free = devices.filter((v) => !v.at);
  return devices.map((v) => {
    if (v.at) return [x + v.at[0], y + v.at[1]];
    let s = ((free.indexOf(v) + 0.5) / free.length) * loop;
    if (s < iw) return [x + inset + s, y + d - inset]; // the near side first: nothing stands in front of it
    if ((s -= iw) < id) return [x + w - inset, y + d - inset - s];
    if ((s -= id) < iw) return [x + w - inset - s, y + inset];
    return [x + inset, y + inset + s - iw];
  });
}

/** `host` is the element to fill; `onPick(device)` runs when a device's label is tapped. Throws where WebGL is missing. */
function createHouse(host, onPick) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  const labels = document.createElement("div");
  labels.className = "house-labels";
  host.replaceChildren(renderer.domElement, labels);

  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(30, 1, 1, 500);
  const sun = new THREE.DirectionalLight("#fff1da", 2.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.normalBias = 0.05;
  scene.add(new THREE.HemisphereLight("#ffffff", "#5d6788", 1.5), sun, sun.target);

  let home = null, people = null, tags = [], corners = [], size = [1, 1, 1], turn = 0.65, tilt = 0.59, frame = 0, shape = "", shown = "";

  function drop(part) {
    if (!part) return;
    scene.remove(part);
    part.traverse((o) => o.geometry?.dispose());
  }

  function tag(className, text, x, y, z, device) {
    const el = document.createElement(device ? "button" : "span");
    el.className = className;
    el.textContent = text; // device names come from the devices themselves, so never as HTML
    if (device) el.addEventListener("click", () => onPick(device));
    labels.append(el);
    tags.push({ el, at: new THREE.Vector3(x, y, z), device });
  }

  function draw() {
    frame = 0;
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    const [sw, sd] = size, reach = Math.hypot(sw, sd) / 2, half = Math.tan((camera.fov * Math.PI) / 360);
    const far = Math.max(reach / (half * camera.aspect), (reach * Math.sin(tilt) + 2) / half) * 1.06;
    camera.position.set(Math.sin(turn) * Math.cos(tilt) * far, Math.sin(tilt) * far, Math.cos(turn) * Math.cos(tilt) * far);
    camera.lookAt(0, 0, 0);
    camera.clearViewOffset();
    camera.updateMatrixWorld();
    // Slide the picture so the house, whatever its shape, is in the middle from every side
    const seen = corners.map((c) => c.clone().project(camera)), mid = (k) => (Math.min(...seen.map((p) => p[k])) + Math.max(...seen.map((p) => p[k]))) / 2;
    camera.setViewOffset(w, h, (mid("x") * w) / 2, (-mid("y") * h) / 2, w, h);
    renderer.render(scene, camera);
    for (const { el, at } of tags) {
      const p = at.clone().project(camera);
      el.style.transform = `translate(-50%, -100%) translate(${(((p.x + 1) / 2) * w).toFixed(1)}px, ${(((1 - p.y) / 2) * h).toFixed(1)}px)`;
      el.style.zIndex = String(Math.round((1 - p.z) * 1e5));
    }
  }
  const redraw = () => { frame = frame || requestAnimationFrame(draw); };

  function build({ rooms, doors, windows, glass_doors: glassDoors }) {
    drop(home);
    const right = Math.max(...rooms.map(({ rect: r }) => r[0] + r[2])), bottom = Math.max(...rooms.map(({ rect: r }) => r[1] + r[3]));
    const left = Math.min(...rooms.map(({ rect: r }) => r[0])), top = Math.min(...rooms.map(({ rect: r }) => r[1]));
    size = [right - left, bottom - top];
    const middle = [(left + right) / 2, (top + bottom) / 2];
    corners = rooms.flatMap(({ rect: [x, y, w, d] }) => [[x, y], [x + w, y], [x, y + d], [x + w, y + d]])
      .flatMap(([x, y]) => [0, WALL_H].map((up) => new THREE.Vector3(x - middle[0], up, y - middle[1])));
    const parts = rooms.flatMap(({ kind, furniture: own, rect: [x, y, w, d] }) => [
      box(w, 0.3, d, FLOORS[kind] || FLOORS.hall, x + w / 2, y + d / 2, -0.3),
      ...(own.length
        ? own.filter((f) => f.item in ITEMS).map((f) => placed(ITEMS[f.item](), x + f.at[0], y + f.at[1], f.turn))
        : [furniture(kind, w, d)].filter((f) => f.length).map((f) => placed(f, x + w / 2, y + d / 2))),
    ]);
    for (const [x1, y1, x2, y2] of wallPieces(rooms, [...doors, ...windows, ...glassDoors])) {
      parts.push(box(x2 - x1 + WALL_W, WALL_H, y2 - y1 + WALL_W, "#e9edf6", (x1 + x2) / 2, (y1 + y2) / 2));
    }
    const glazed = [...windows.map((g) => [g, SILL_H]), ...glassDoors.map((g) => [g, TRACK_H])];
    for (const [[x1, y1, x2, y2], sill] of glazed) {
      const w = Math.abs(x2 - x1), d = Math.abs(y2 - y1), x = (x1 + x2) / 2, y = (y1 + y2) / 2;
      const glass = box(w || 0.12, WALL_H - sill, d || 0.12, "#ffffff", x, y, sill);
      glass.material = GLASS;
      glass.castShadow = false; // daylight comes through
      parts.push(box(w || WALL_W, sill, d || WALL_W, "#e9edf6", x, y), glass);
      parts.push(box(w ? 0.12 : 0.25, WALL_H - sill, d ? 0.12 : 0.25, "#ffffff", x, y, sill)); // the bar in the middle
    }
    home = group(parts, { pos: [-middle[0], 0, -middle[1]] });
    scene.add(home);
    const reach = Math.hypot(...size) / 2 + 3;
    sun.position.set(-reach * 0.7, reach * 1.6, reach * 0.5);
    Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: reach * 4 });
    sun.shadow.camera.updateProjectionMatrix();
    return middle;
  }

  let middle = [0, 0];
  function show(house, devices) {
    const plan = JSON.stringify(house), who = JSON.stringify(devices.map((d) => [d.mac, d.name, d.room, d.at, d.turn, d.online, d.is_on, d.detail, d.group]));
    if (plan === shape && who === shown) return;
    if (plan !== shape) middle = build(house);
    shape = plan;
    shown = who;
    drop(people);
    labels.replaceChildren();
    tags = [];
    const parts = [];
    for (const room of house.rooms) {
      const here = devices.filter((v) => v.room === room.id);
      spots(room, here).forEach(([px, py], i) => {
        const v = here[i], at = [px - middle[0], 0, py - middle[1]];
        parts.push(placed(deviceModel(v), at[0], at[2], v.turn));
        const extra = !v.online ? "Offline" : v.is_on != null ? (v.is_on ? "On" : "Off") : v.group === "air" ? v.detail : "";
        tag(`house-device${v.online ? "" : " is-off"}${v.is_on ? " is-on" : ""}`, extra ? `${v.name} · ${extra}` : v.name, at[0], 4.4, at[2], v);
      });
    }
    people = parts.length ? group(parts) : null;
    if (people) scene.add(people);
    redraw();
  }

  let grip = null;
  const canvas = renderer.domElement;
  canvas.addEventListener("pointerdown", (e) => { grip = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener("pointermove", (e) => {
    if (!grip) return;
    turn -= (e.clientX - grip[0]) * 0.008;
    tilt = Math.min(1.5, Math.max(0.45, tilt + (e.clientY - grip[1]) * 0.006));
    grip = [e.clientX, e.clientY];
    redraw();
  });
  for (const type of ["pointerup", "pointercancel"]) canvas.addEventListener(type, () => { grip = null; });
  canvas.addEventListener("webglcontextrestored", redraw); // iPadOS may drop it while in the background
  const watch = new ResizeObserver(redraw);
  watch.observe(host);

  return {
    show,
    dispose() {
      cancelAnimationFrame(frame);
      watch.disconnect();
      drop(home);
      drop(people);
      materials.forEach((m) => m.dispose());
      materials.clear();
      renderer.dispose();
      renderer.forceContextLoss();
      host.replaceChildren();
    },
  };
}

export { createHouse, wallPieces, spots };
