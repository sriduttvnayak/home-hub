/* Draws the routine chart's 3D pictures. One hidden WebGL canvas renders every card's model and copies it onto the
   card, and frames are only drawn while a short show is playing, so a still chart costs no GPU time. */
import { MODELS, THREE, star } from "./routine-models.js";

const SHOW_MS = 2800;
const FRAME_MS = 1000 / 30 - 2; // 30 a second is smooth enough here and halves the work on a 60 or 120 Hz iPad
const kindOf = (stepId) => stepId.slice(stepId.indexOf("-") + 1);

function buildScene() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 30);
  const key = new THREE.DirectionalLight("#fff4e0", 2.6), rim = new THREE.DirectionalLight("#b9c8ff", 1.1);
  key.position.set(3, 5, 6);
  rim.position.set(-5, 2, -2);
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(1.15, 40), new THREE.MeshBasicMaterial({ color: "#1b1030", transparent: true, opacity: 0.2 }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.scale.y = 0.6;
  shadow.position.y = -1.12;
  const party = [...Array(10)].map((_, i) => star(0.15, ["#ffe066", "#ff8fc0", "#7dd3fc"][i % 3]));
  scene.add(new THREE.HemisphereLight("#ffffff", "#a994c9", 2.1), key, rim, shadow, ...party);
  return { scene, camera, party };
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

/** `makeRenderer` is replaceable so tests can run without a GPU. */
function createStage(makeRenderer = () => new THREE.WebGLRenderer({ antialias: true, alpha: true })) {
  const renderer = makeRenderer(); // throws where WebGL is missing; the caller keeps the emoji
  const { scene, camera, party } = buildScene();
  const models = {}, cards = new Map(), playing = new Map();
  const still = !!(globalThis.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
  let frame = 0, last = 0, size = "";

  function draw(id, p, celebrate) {
    const { canvas } = cards.get(id);
    const w = canvas.width, h = canvas.height;
    if (!w || !h) return;
    if (size !== `${w}x${h}`) {
      size = `${w}x${h}`;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.position.set(0, 0.55, 6.3 * Math.max(1, 1.12 / camera.aspect)); // step back on narrow cards
      camera.lookAt(0, 0.02, 0);
      camera.updateProjectionMatrix();
    }
    const kind = kindOf(id);
    const model = models[kind] || (models[kind] = MODELS[kind]());
    model.tick(p);
    throwStars(party, celebrate ? p : 0);
    scene.add(model.group);
    renderer.render(scene, camera);
    scene.remove(model.group);
    const pen = canvas.getContext("2d");
    pen.clearRect(0, 0, w, h);
    pen.drawImage(renderer.domElement, 0, 0);
  }

  function step(now) {
    frame = 0;
    if (now - last >= FRAME_MS) {
      last = now;
      playing.forEach((show, id) => {
        if (show.start == null) show.start = now + show.delay;
        const p = Math.min(1, Math.max(0, (now - show.start) / SHOW_MS));
        if (p === 1) playing.delete(id);
        if (p > 0) draw(id, p === 1 ? 0 : p, show.celebrate);
      });
    }
    if (playing.size) frame = requestAnimationFrame(step);
  }

  function stop() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    playing.clear();
  }

  function play(id, { delay = 0, celebrate = false } = {}) {
    if (still || !cards.has(id)) return;
    playing.set(id, { delay, celebrate, start: null });
    if (!frame) frame = requestAnimationFrame(step);
  }

  return {
    has: (id) => kindOf(id) in MODELS,
    add: (id, canvas) => cards.set(id, { canvas }),
    play,
    stop,
    /** Match the canvases to their cards and draw every picture at rest. */
    resize() {
      const ratio = Math.min(2, globalThis.devicePixelRatio || 1);
      cards.forEach(({ canvas }, id) => {
        const w = Math.round(canvas.clientWidth * ratio), h = Math.round(canvas.clientHeight * ratio);
        if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
        if (!playing.has(id)) draw(id, 0, false);
      });
    },
    /** Every picture does its little show, one after another. */
    playAll: () => [...cards.keys()].forEach((id, i) => play(id, { delay: i * 180 })),
  };
}

export { createStage };
