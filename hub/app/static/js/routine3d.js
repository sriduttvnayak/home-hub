/* Draws the routine chart's pictures. One hidden WebGL canvas renders every card's model and copies it onto the
   card, and frames are only drawn while a short show is playing, so a still chart costs no GPU time. */
import { bake } from "./routine-bake.js";
import { THREE } from "./routine-basics.js";
import { star } from "./routine-paper.js";

const SHOW_MS = 2800;
const FRAME_MS = 1000 / 30 - 2; // 30 a second is smooth enough here and halves the work on a 60 or 120 Hz iPad
const MAX_PX = 1200; // a canvas without its stylesheet would otherwise grow with every resize
const restCache = new Map(); // `${id}|${done}|${w}x${h}` -> offscreen resting canvas, reused across tab switches

function cacheResting(key, src) {
  if (!globalThis.document?.createElement) return;
  try {
    const snap = document.createElement("canvas");
    snap.width = src.width;
    snap.height = src.height;
    const ctx = snap.getContext && snap.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(src, 0, 0);
    if (restCache.size > 40) restCache.clear();
    restCache.set(key, snap);
  } catch {
    /* ignore in headless test environments */
  }
}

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
  room.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
  return map;
}

function studioRenderer() {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.toneMapping = THREE.NeutralToneMapping; // keeps toy colors rich
  renderer.toneMappingExposure = 1.24;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  return renderer;
}

/** The floor: invisible except for the model's cast shadow and a soft dark patch right under it. */
function buildFloor() {
  const N = 64, pixels = new Uint8Array(N * N * 4);
  for (let i = 0; i < N * N; i++) {
    const r = Math.hypot((i % N) - N / 2 + 0.5, Math.floor(i / N) - N / 2 + 0.5) / (N / 2);
    pixels.set([42, 16, 52, 120 * Math.max(0, 1 - r) ** 1.6], i * 4);
  }
  const map = new THREE.DataTexture(pixels, N, N);
  map.magFilter = THREE.LinearFilter;
  map.colorSpace = THREE.SRGBColorSpace;
  map.needsUpdate = true;
  const patch = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 2.4), new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false }));
  const cast = new THREE.Mesh(new THREE.PlaneGeometry(7, 7), new THREE.ShadowMaterial({ color: "#2a1034", opacity: 0.2, depthWrite: false }));
  cast.receiveShadow = true;
  cast.position.z = 0.002;
  const floor = new THREE.Group();
  floor.add(patch, cast);
  floor.rotation.x = -Math.PI / 2;
  return floor;
}

function buildScene() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 30);
  const key = new THREE.DirectionalLight("#fff1da", 3.7), rim = new THREE.DirectionalLight("#b9c8ff", 1.2);
  key.position.set(-2.6, 6.4, 3.4);
  rim.position.set(5, 3, -3);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -2.1, right: 2.1, top: 2.1, bottom: -2.1, near: 1, far: 13 });
  key.shadow.normalBias = 0.025;
  key.shadow.radius = 6;
  const floor = buildFloor();
  const party = [...Array(10)].map((_, i) => star(1, ["#ffe066", "#ff8fc0", "#7dd3fc"][i % 3]));
  scene.add(new THREE.HemisphereLight("#fffaf2", "#9e8cb8", 0.52), key, rim, floor, ...party);
  return { scene, camera, party, floor };
}

function throwStars(party, p) {
  const q = Math.min(1, p * 1.6);
  party.forEach((s, i) => {
    const a = (i / party.length) * Math.PI * 2;
    s.visible = q > 0 && q < 1;
    s.position.set(Math.cos(a) * 1.7 * Math.sqrt(q), Math.sin(a) * 1.2 * Math.sqrt(q) - 0.5 * q * q, 0.9);
    s.scale.setScalar(Math.max(0.001, 0.17 * (1 - q)));
    s.rotation.z = q * 5 + i;
  });
}

/** A sense of weight: the model crouches before its show and lands with a small, fading wobble. */
function squash(p) {
  if (p <= 0 || p >= 1) return 0;
  if (p < 0.12) return -0.07 * Math.sin((p / 0.12) * Math.PI);
  if (p < 0.8) return 0;
  const q = (p - 0.8) / 0.2;
  return -0.08 * Math.sin(q * Math.PI * 3) * (1 - q) ** 1.5;
}

/** Note where a model's lowest point rests, so the floor can meet it, the middle of the finished picture, and how close
    the camera can come. */
function place(model) {
  model.tick(0);
  const { min, max } = new THREE.Box3().setFromObject(model.group);
  const lean = 0.34 * Math.max(0, max.z); // seen from above, whatever sticks out in front also hangs lower
  const holder = new THREE.Group();
  holder.add(model.group);
  return Object.assign(model, { holder, floor: min.y, middle: (min.y - lean + max.y) / 2, tall: max.y - min.y + lean, wide: 2 * Math.max(max.x, -min.x) });
}

/** `art` comes from loadArt() in routine-models.js. `makeRenderer` is replaceable so tests can run without a GPU. */
function createStage(art, makeRenderer = studioRenderer) {
  const makers = { ...art.MODELS }, broken = new Set();
  const kindOf = (stepId) => (stepId in makers ? stepId : stepId.slice(stepId.indexOf("-") + 1));
  const renderer = makeRenderer(); // throws where WebGL is missing; the caller keeps the emoji
  const { scene, camera, party, floor } = buildScene();
  if (renderer.isWebGLRenderer) {
    const light = () => { scene.environment = studioReflections(renderer); };
    scene.environmentIntensity = 0.72;
    light();
    renderer.domElement.addEventListener("webglcontextlost", (e) => e.preventDefault());
    renderer.domElement.addEventListener("webglcontextrestored", light); // iPadOS may drop it while in the background
  }
  const models = {}, cards = new Map(), playing = new Map(), finished = new Set(), lastShow = {};
  const still = !!(globalThis.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
  const eye = new THREE.Vector3();
  let waiting = []; // pictures not built yet: one per frame, so opening the page never freezes it
  let frame = 0, last = 0, size = "";

  /** Build a picture the first time it is needed. If that fails, fetch its backup and draw it again; the emoji stays meanwhile. */
  function build(kind) {
    try {
      models[kind] = place(bake(makers[kind]()));
    } catch (err) {
      if (broken.has(kind)) return; // its backup failed too, or is on its way
      broken.add(kind);
      console.warn(`The "${kind}" picture failed, using its backup`, err);
      art.backup().then((spare) => {
        makers[kind] = spare[kind];
        cards.forEach((_, other) => { if (kindOf(other) === kind) waiting.push(other); });
        wake();
      }).catch((e) => console.warn("The backup did not load", e));
    }
  }

  /** Any of the picture's shows, but not the one it did last. */
  function surprise(id) {
    const kind = kindOf(id);
    if (!models[kind]) build(kind); // only a built picture knows how many it has
    const count = models[kind]?.shows || 1, last = lastShow[kind];
    const others = [...Array(count).keys()].filter((n) => n !== last || count === 1);
    return (lastShow[kind] = others[Math.floor(Math.random() * others.length)]);
  }

  function draw(id, p, celebrate, show = 0) {
    const card = cards.get(id), { canvas } = card;
    const w = canvas.width, h = canvas.height;
    if (!w || !h) return;
    if (size !== `${w}x${h}`) {
      size = `${w}x${h}`;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
    const kind = kindOf(id);
    if (!models[kind]) build(kind);
    const model = models[kind];
    if (!model) return;
    model.tick(p, finished.has(id), celebrate, show);
    floor.position.y = model.floor - 0.01;
    const s = squash(p);
    model.holder.scale.set(1 - s / 2, 1 + s, 1 - s / 2);
    model.holder.position.y = -s * model.floor;
    // Fill the card at rest, and ease back during a show to leave room for the jumps
    const near = Math.max((model.tall + 0.3) / 2.96, (model.wide + 0.2) / (2.96 * camera.aspect));
    const far = Math.max(near, 1.12, 1.2 / camera.aspect);
    eye.set(0, 2, 6.1).multiplyScalar(near + (far - near) * Math.min(1, Math.sin(Math.PI * p) * 1.5));
    camera.position.set(eye.x, eye.y + model.middle, eye.z);
    camera.lookAt(0, model.middle, 0);
    throwStars(party, celebrate ? p : 0);
    scene.add(model.holder);
    renderer.render(scene, camera);
    scene.remove(model.holder);
    const pen = canvas.getContext("2d");
    pen.clearRect(0, 0, w, h);
    pen.drawImage(renderer.domElement, 0, 0);
    if (p === 0 && !celebrate) cacheResting(`${id}|${finished.has(id) ? 1 : 0}|${w}x${h}`, renderer.domElement);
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
        if (p > 0) draw(id, p === 1 ? 0 : p, show.celebrate, show.show);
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

  /** Finishing a step plays a surprise unless `show` asks for a certain one; otherwise it is the picture's first show. */
  function play(id, { delay = 0, celebrate = false, show = null } = {}) {
    if (still || !cards.has(id)) return;
    waiting = waiting.filter((other) => other !== id || !models[kindOf(id)]); // no flash of the resting picture first
    playing.set(id, { delay, celebrate, show: show ?? (celebrate ? surprise(id) : 0), start: null });
    wake();
  }

  return {
    has: (id) => kindOf(id) in makers,
    /** `onReady` runs once, when the first picture is on the canvas. */
    add: (id, canvas, onReady = null) => cards.set(id, { canvas, onReady }),
    play,
    stop,
    /** Some pictures look different once their step is done. */
    setDone(id, done) {
      if (finished.has(id) === done) return;
      finished[done ? "add" : "delete"](id);
      if (models[kindOf(id)] && !playing.has(id)) { waiting.push(id); wake(); }
    },
    /** Give the GPU memory back; the stage cannot be used after this. */
    close() {
      stop();
      renderer.dispose?.();
      renderer.forceContextLoss?.();
    },
    /** Match the canvases to their cards and draw every picture at rest. */
    resize() {
      waiting = [];
      const ratio = Math.min(2, globalThis.devicePixelRatio || 1);
      cards.forEach(({ canvas, onReady }, id) => {
        const w = Math.min(MAX_PX, Math.round(canvas.clientWidth * ratio)), h = Math.min(MAX_PX, Math.round(canvas.clientHeight * ratio));
        if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
        const cached = restCache.get(`${id}|${finished.has(id) ? 1 : 0}|${w}x${h}`);
        if (cached && w && h && !playing.has(id)) {
          const pen = canvas.getContext("2d");
          pen.clearRect(0, 0, w, h);
          pen.drawImage(cached, 0, 0);
          if (onReady) { onReady(); cards.get(id).onReady = null; }
          return;
        }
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
