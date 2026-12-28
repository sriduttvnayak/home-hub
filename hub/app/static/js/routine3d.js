/* Draws the routine chart's 3D pictures. One hidden WebGL canvas renders every card's model and copies it onto the
   card, and frames are only drawn while a short show is playing, so a still chart costs no GPU time. */
import { bake } from "./routine-bake.js";
import { MODELS, THREE, star } from "./routine-models.js";

const SHOW_MS = 2800;
const FRAME_MS = 1000 / 30 - 2; // 30 a second is smooth enough here and halves the work on a 60 or 120 Hz iPad
const MAX_PX = 1200; // a canvas without its stylesheet would otherwise grow with every resize
const kindOf = (stepId) => stepId.slice(stepId.indexOf("-") + 1);

/** Soft studio light for the shiny parts to reflect: a pale room with a few glowing panels. */
function studioReflections(renderer) {
  const room = new THREE.Scene();
  const panel = (w, h, d, color, glow, ...pos) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(glow), side: THREE.DoubleSide }));
    m.position.set(...pos);
    room.add(m);
  };
  panel(20, 20, 20, "#a9a4c4", 0.5, 0, 0, 0);
  panel(20, 0.1, 20, "#6d5f86", 0.5, 0, -9.8, 0);
  panel(7, 0.1, 7, "#fff6e8", 3.2, 0, 9.5, 2);
  panel(0.1, 7, 5, "#ffffff", 6, -9.5, 3, 3);
  panel(0.1, 6, 3, "#cfe0ff", 4, 9.5, 2, 2);
  const maker = new THREE.PMREMGenerator(renderer);
  const map = maker.fromScene(room, 0.03).texture;
  maker.dispose();
  return map;
}

function studioRenderer() {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.toneMapping = THREE.NeutralToneMapping; // keeps toy colors rich
  renderer.toneMappingExposure = 1.16;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  return renderer;
}

/** The round stand every model sits on. */
function buildStand() {
  const disc = (r, h, y, color, look) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r + 0.03, h, 64), new THREE.MeshStandardMaterial({ color, roughness: 0.4, ...look }));
    m.position.y = y;
    m.receiveShadow = true;
    return m;
  };
  const stand = new THREE.Group();
  stand.add(disc(1.2, 0.09, -0.045, "#fff1dc"), disc(1.24, 0.035, -0.105, "#f7c04a", { metalness: 0.75, roughness: 0.22 }), disc(1.3, 0.1, -0.17, "#f49ac1"));
  return stand;
}

function buildScene() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 30);
  const key = new THREE.DirectionalLight("#fff1da", 3.7), rim = new THREE.DirectionalLight("#b9c8ff", 1.2);
  key.position.set(-4, 5.4, 3);
  rim.position.set(5, 3, -3);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -2.1, right: 2.1, top: 2.1, bottom: -2.1, near: 1, far: 13 });
  key.shadow.normalBias = 0.025;
  key.shadow.radius = 3.5;
  const stand = buildStand();
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(1.5, 48), new THREE.MeshBasicMaterial({ color: "#1b1030", transparent: true, opacity: 0.22 }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0.1, -0.23, 0);
  stand.add(shadow);
  const party = [...Array(10)].map((_, i) => star(0.15, ["#ffe066", "#ff8fc0", "#7dd3fc"][i % 3]));
  scene.add(new THREE.HemisphereLight("#ffffff", "#a994c9", 0.45), key, rim, stand, ...party);
  return { scene, camera, party, stand };
}

function throwStars(party, p) {
  const q = Math.min(1, p * 1.6);
  party.forEach((s, i) => {
    const a = (i / party.length) * Math.PI * 2;
    s.visible = q > 0 && q < 1;
    s.position.set(Math.cos(a) * 1.7 * Math.sqrt(q), Math.sin(a) * 1.2 * Math.sqrt(q) - 0.5 * q * q, 0.9);
    s.scale.setScalar(Math.max(0.001, 1 - q));
    s.rotation.z = q * 5 + i;
  });
}

/** Note where a model's lowest point rests, so the stand can meet it, and the middle of the finished picture. */
function place(model) {
  model.tick(0);
  const { min, max } = new THREE.Box3().setFromObject(model.group);
  return Object.assign(model, { floor: min.y, middle: (min.y - 0.3 + max.y) / 2 });
}

/** `makeRenderer` is replaceable so tests can run without a GPU. */
function createStage(makeRenderer = studioRenderer) {
  const renderer = makeRenderer(); // throws where WebGL is missing; the caller keeps the emoji
  const { scene, camera, party, stand } = buildScene();
  if (renderer.isWebGLRenderer) {
    const light = () => { scene.environment = studioReflections(renderer); };
    scene.environmentIntensity = 0.62;
    light();
    renderer.domElement.addEventListener("webglcontextrestored", light); // iPadOS may drop it while in the background
  }
  const models = {}, cards = new Map(), playing = new Map();
  const still = !!(globalThis.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
  const eye = new THREE.Vector3();
  let waiting = []; // pictures not built yet: one per frame, so opening the page never freezes it
  let frame = 0, last = 0, size = "";

  function draw(id, p, celebrate) {
    const card = cards.get(id), { canvas } = card;
    const w = canvas.width, h = canvas.height;
    if (!w || !h) return;
    if (size !== `${w}x${h}`) {
      size = `${w}x${h}`;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      eye.set(0, 2.15, 7.1).multiplyScalar(Math.max(1, 1.2 / camera.aspect)); // step back on narrow cards
      camera.updateProjectionMatrix();
    }
    const kind = kindOf(id);
    const model = models[kind] || (models[kind] = place(bake(MODELS[kind]())));
    model.tick(p);
    stand.position.y = model.floor;
    camera.position.set(eye.x, eye.y + model.middle, eye.z);
    camera.lookAt(0, model.middle, 0);
    throwStars(party, celebrate ? p : 0);
    scene.add(model.group);
    renderer.render(scene, camera);
    scene.remove(model.group);
    const pen = canvas.getContext("2d");
    pen.clearRect(0, 0, w, h);
    pen.drawImage(renderer.domElement, 0, 0);
    if (card.onReady) card.onReady();
    card.onReady = null;
  }

  function step(now) {
    frame = 0;
    if (waiting.length) {
      draw(waiting.shift(), 0, false);
    } else if (now - last >= FRAME_MS) {
      last = now;
      playing.forEach((show, id) => {
        if (show.start == null) show.start = now + show.delay;
        const p = Math.min(1, Math.max(0, (now - show.start) / SHOW_MS));
        if (p === 1) playing.delete(id);
        if (p > 0) draw(id, p === 1 ? 0 : p, show.celebrate);
      });
    }
    wake();
  }

  function wake() {
    if (!frame && (waiting.length || playing.size)) frame = requestAnimationFrame(step);
  }

  function stop() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    playing.clear();
    waiting = [];
  }

  function play(id, { delay = 0, celebrate = false } = {}) {
    if (still || !cards.has(id)) return;
    playing.set(id, { delay, celebrate, start: null });
    wake();
  }

  return {
    has: (id) => kindOf(id) in MODELS,
    /** `onReady` runs once, when the first picture is on the canvas. */
    add: (id, canvas, onReady = null) => cards.set(id, { canvas, onReady }),
    play,
    stop,
    /** Match the canvases to their cards and draw every picture at rest. */
    resize() {
      waiting = [];
      const ratio = Math.min(2, globalThis.devicePixelRatio || 1);
      cards.forEach(({ canvas }, id) => {
        const w = Math.min(MAX_PX, Math.round(canvas.clientWidth * ratio)), h = Math.min(MAX_PX, Math.round(canvas.clientHeight * ratio));
        if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
        if (!models[kindOf(id)]) waiting.push(id);
        else if (!playing.has(id)) draw(id, 0, false);
      });
      wake();
    },
    /** Every picture does its little show, one after another. */
    playAll: () => [...cards.keys()].forEach((id, i) => play(id, { delay: i * 180 })),
  };
}

export { createStage };
