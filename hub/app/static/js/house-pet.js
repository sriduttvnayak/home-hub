/* The family dog in the 3D house: a curly goldendoodle who strolls from room to room and naps in his bed, each time somewhere else.
   He is drawn over the finished picture of the house, so a walk costs the iPad little, and a nap costs nothing. */
import { THREE, group, surface, box, ball, lathe, join, PI, sin, cos } from "./house-shapes.js";

const { min, max, abs, floor, hypot, atan2, random } = Math;
const CELL = 0.5, GIRTH = 0.5, BED = 1.6; // feet: the map's squares, the room he needs to pass, and to lie down
const PACE = 2.7, SIZE = 1.3; // feet a second; a little bigger than life, to be seen from up here
const COAT = "#c4a07a", DARK = "#a17c5a", CREAM = "#f3e6d0", NOSE = "#7a4a3e";

/* ---------- Finding the way ---------- */
/** What he can walk on, from the rooms and the boxes [left, top, right, bottom] he must go around. */
function makeMap(rooms, obstacles) {
  const right = max(...rooms.map(({ rect: r }) => r[0] + r[2])), bottom = max(...rooms.map(({ rect: r }) => r[1] + r[3]));
  const nx = Math.ceil(right / CELL), ny = Math.ceil(bottom / CELL), walk = new Uint8Array(nx * ny), rest = new Uint8Array(nx * ny);
  const paint = (grid, [x1, y1, x2, y2], value) => {
    for (let j = max(0, Math.ceil(y1 / CELL - 0.5)); j <= min(ny - 1, floor(y2 / CELL - 0.5)); j++) {
      for (let i = max(0, Math.ceil(x1 / CELL - 0.5)); i <= min(nx - 1, floor(x2 / CELL - 0.5)); i++) grid[j * nx + i] = value;
    }
  };
  for (const { kind, rect: [x, y, w, d] } of rooms) {
    if (kind === "closet" || kind === "pantry") continue;
    paint(walk, [x, y, x + w, y + d], 1);
    if (kind !== "bath" && kind !== "garage") paint(rest, [x + BED, y + BED, x + w - BED, y + d - BED], 1);
  }
  for (const [x1, y1, x2, y2] of obstacles) {
    paint(walk, [x1 - GIRTH, y1 - GIRTH, x2 + GIRTH, y2 + GIRTH], 0);
    paint(rest, [x1 - BED, y1 - BED, x2 + BED, y2 + BED], 0);
  }
  const at = (n) => [((n % nx) + 0.5) * CELL, (floor(n / nx) + 0.5) * CELL];
  const free = (x, y) => walk[floor(y / CELL) * nx + floor(x / CELL)] === 1;
  const near = ([x, y]) => {
    let best = -1, least = Infinity;
    walk.forEach((ok, n) => {
      if (!ok) return;
      const [a, b] = at(n), far = hypot(a - x, b - y);
      if (far < least) { least = far; best = n; }
    });
    return best;
  };
  /** Steps back to `from` for every square he can reach. */
  const reach = (from) => {
    const back = new Int32Array(nx * ny).fill(-1), queue = [near(from)];
    if (queue[0] < 0) return null;
    back[queue[0]] = queue[0];
    for (let k = 0; k < queue.length; k++) {
      const n = queue[k], i = n % nx;
      for (const m of [i > 0 ? n - 1 : -1, i < nx - 1 ? n + 1 : -1, n - nx, n + nx]) {
        if (m >= 0 && m < walk.length && walk[m] && back[m] < 0) { back[m] = n; queue.push(m); }
      }
    }
    return { back, squares: queue };
  };
  const clear = ([x1, y1], [x2, y2]) => {
    const steps = Math.ceil(hypot(x2 - x1, y2 - y1) / 0.2);
    for (let k = 0; k <= steps; k++) if (!free(x1 + ((x2 - x1) * k) / steps, y1 + ((y2 - y1) * k) / steps)) return false;
    return true;
  };
  /** A smooth way to a random place at least `far` feet off; with `bed`, one with space for his bed. */
  const wander = (from, far, bed) => {
    const found = reach(from);
    if (!found) return null;
    const good = found.squares.filter((n) => !bed || rest[n]), away = good.filter((n) => { const [x, y] = at(n); return hypot(x - from[0], y - from[1]) > far; });
    const pick = away.length ? away : good;
    if (!pick.length) return null;
    let n = pick[floor(random() * pick.length)];
    const steps = [at(n)];
    while (found.back[n] !== n) steps.push(at((n = found.back[n])));
    steps.reverse();
    const straight = [steps[0]]; // pull the string tight, then round the corners
    for (let k = 0; k < steps.length - 1;) {
      let next = steps.length - 1;
      while (next > k + 1 && !clear(steps[k], steps[next])) next--;
      straight.push(steps[(k = next)]);
    }
    const path = [straight[0]];
    for (let k = 1; k < straight.length - 1; k++) {
      const p = straight[k], toward = (q) => { const far = hypot(q[0] - p[0], q[1] - p[1]), t = min(0.5, 1 / far); return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]; };
      const a = toward(straight[k - 1]), b = toward(straight[k + 1]);
      const round = [0, 0.2, 0.4, 0.6, 0.8, 1].map((t) => [0, 1].map((i) => (1 - t) ** 2 * a[i] + 2 * t * (1 - t) * p[i] + t * t * b[i]));
      path.push(...(round.every(([x, y]) => free(x, y)) ? round : [p])); // no cutting through a wall's corner
    }
    path.push(steps[steps.length - 1]);
    return path;
  };
  return { wander, walk, rest, nx };
}

/* ---------- How he looks ---------- */
/** A ball of curls. */
function fluff(rx, ry, rz, name, x = 0, y = 0, z = 0, curl = 0.09) {
  const mesh = ball(1, name), { position } = mesh.geometry.attributes, v = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i);
    const lump = sin(v.x * 9 + v.y * 5 + x * 7) * sin(v.y * 9 + v.z * 4 + y * 5) + 0.6 * sin(v.z * 13 + v.x * 6 + z * 9) * sin(v.y * 14 + v.x * 3);
    v.multiplyScalar(1 + lump * curl);
    position.setXYZ(i, v.x * rx, v.y * ry, v.z * rz);
  }
  mesh.geometry.computeVertexNormals();
  mesh.position.set(x, y, z);
  return mesh;
}
const part = (meshes, x, y, z, ...children) => {
  const g = join(group(meshes));
  g.position.set(x, y, z);
  if (children.length) g.add(...children);
  return g;
};

function face(asleep) { // around the neck joint, looking along z
  const eyes = [-1, 1].map((s) => (asleep ? box(0.1, 0.02, 0.03, "black", s * 0.15, 0.6, 0.2, 0.01) : ball(0.045, "gloss", s * 0.15, 0.61, 0.19)));
  return [
    fluff(0.37, 0.35, 0.36, COAT, 0, 0.24, 0.28), fluff(0.27, 0.16, 0.24, CREAM, 0, 0.53, 0.26, 0.16), fluff(0.12, 0.13, 0.12, CREAM, 0.04, 0.68, 0.28, 0.2),
    fluff(0.26, 0.2, 0.25, CREAM, 0, 0.1, 0.58, 0.12), fluff(0.18, 0.17, 0.14, CREAM, 0, -0.06, 0.58, 0.16), ball(0.075, NOSE, 0, 0.79, 0.12, 0.8), ...eyes,
    ...[-1, 1].map((s) => fluff(0.1, 0.07, 0.08, DARK, s * 0.15, 0.33, 0.55, 0.14)),
    ...(asleep ? [] : [box(0.1, 0.03, 0.16, "#d8737d", 0, 0.7, -0.05, 0.015, [0.5, 0, 0])]),
  ];
}
const ear = (s) => part([fluff(0.12, 0.33, 0.2, DARK, s * 0.06, -0.26, 0, 0.13), fluff(0.11, 0.14, 0.16, COAT, s * 0.03, -0.04, 0, 0.12)], s * 0.34, 0.42, 0.24);

function standing() {
  const leg = (x, z, back) => {
    const lower = part([fluff(0.13, 0.32, 0.14, COAT, 0, -0.22, 0), fluff(0.15, 0.1, 0.2, CREAM, 0, -0.5, 0.05)], 0, -0.46, 0);
    return { lower, upper: part([fluff(back ? 0.2 : 0.17, 0.36, back ? 0.27 : 0.19, COAT, 0, -0.14, 0)], x, 1.08, z, lower) };
  };
  const legs = [leg(-0.23, 0.55), leg(0.23, 0.55), leg(-0.23, -0.6, true), leg(0.23, -0.6, true)], ears = [ear(-1), ear(1)];
  const head = part(face(false), 0, 1.55, 0.78, ...ears);
  const tail = part([fluff(0.09, 0.2, 0.1, COAT, 0, 0.12, -0.08), fluff(0.13, 0.22, 0.15, COAT, 0, 0.36, -0.2, 0.15), fluff(0.12, 0.17, 0.13, CREAM, 0, 0.58, -0.22, 0.17)], 0, 1.42, -0.88);
  const strap = (z, r) => { const m = lathe([[r, -0.05], [r + 0.03, -0.05], [r + 0.03, 0.05], [r, 0.05]], "#2450a8"); m.rotation.x = PI / 2; m.position.set(0, 1.28, z); return m; };
  const body = part([
    fluff(0.42, 0.42, 0.62, COAT, 0, 1.28, -0.42), fluff(0.43, 0.46, 0.55, COAT, 0, 1.28, 0.32), fluff(0.3, 0.36, 0.26, CREAM, 0, 1.18, 0.68, 0.13), fluff(0.27, 0.36, 0.3, COAT, 0, 1.55, 0.68),
    strap(0.2, 0.47), box(0.24, 0.07, 0.42, "#2450a8", 0, 0.3, 1.74, 0.03),
  ], 0, 0, 0, head, tail, ...legs.map((l) => l.upper));
  return { body, head, tail, ears, legs };
}
function curledUp() {
  const parts = [];
  for (let k = 0; k < 13; k++) { // a comma of fur from his rump round to his shoulders
    const t = k / 12, a = -0.5 + t * 4.1, r = 0.31 + sin(t * PI) * 0.09;
    parts.push(fluff(r, r * 0.95, r, COAT, cos(a) * 0.5, 0.42, sin(a) * 0.5, 0.05));
  }
  parts.push(fluff(0.36, 0.3, 0.36, COAT, 0, 0.36, 0, 0.05)); // his middle
  for (let k = 0; k < 5; k++) parts.push(fluff(0.13, 0.12, 0.15, k > 3 ? CREAM : COAT, 0.72 - k * 0.17, 0.3, -0.3 - sin(k * 0.7) * 0.42, 0.12)); // the tail closes the circle
  parts.push(fluff(0.13, 0.11, 0.26, COAT, -0.2, 0.25, 0.86), fluff(0.13, 0.1, 0.14, CREAM, -0.02, 0.25, 1.02, 0.14), fluff(0.13, 0.1, 0.14, CREAM, 0.2, 0.25, 0.95, 0.14));
  const head = part([...face(true), ear(-1), ear(1)], -0.5, 0.42, 0.22);
  head.rotation.set(0.2, 0.55, 0.12);
  return part(parts, 0, 0, 0, head);
}
const basket = () => part([
  lathe([[0, 0], [1.25, 0], [1.42, 0.1], [1.46, 0.3], [1.34, 0.46], [1.16, 0.44], [1.06, 0.26], [0, 0.22]], "charcoal"), lathe([[0, 0.26], [0.85, 0.27], [1.08, 0.22], [1.08, 0.18]], "sand"),
], 0, 0, 0);

/** `look` tells what stands in front of him, as shader values: `depth` is a depth picture of the house, `size` its size, `on` whether to use it. */
function createPet(look) {
  const scene = new THREE.Scene(), root = new THREE.Group(), own = new Map(), all = new THREE.Group(), { body, head, tail, ears, legs } = standing(), sleeper = curledUp(), bed = basket();
  const dog = group([body, sleeper], { scale: SIZE });
  const shadow = (size) => {
    const material = new THREE.ShaderMaterial({
      uniforms: { ...look, strength: { value: 0 } }, transparent: true, depthWrite: false,
      vertexShader: "varying vec2 at; void main() { at = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `uniform sampler2D depth; uniform vec2 size; uniform float on, strength; varying vec2 at;
        void main() {
          if (on > 0.5 && gl_FragCoord.z > texture2D(depth, gl_FragCoord.xy / size).r + 0.000004) discard;
          gl_FragColor = vec4(0.08, 0.05, 0.03, strength * smoothstep(1.0, 0.25, length(at)));
        }`,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(...size), material);
    mesh.rotation.x = -PI / 2;
    mesh.position.y = 0.19;
    return mesh;
  };
  const under = shadow([1.7, 3.4]), underBed = shadow([4.2, 4.2]);
  root.add(dog, under);
  const place = group([bed, underBed], { scale: 1.12 });
  all.add(root, place);
  all.traverse((m) => { // his own copies of the surfaces, which hide what stands behind a wall
    if (!m.isMesh || m.material.isShaderMaterial) return;
    const from = m.material;
    if (!own.has(from)) {
      const mine = from.clone();
      if (!mine.emissiveIntensity || !mine.emissive.getHex()) mine.roughness = max(mine.roughness, from === surface("gloss") ? 0 : 0.85);
      mine.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, { houseDepth: look.depth, houseSize: look.size, houseOn: look.on });
        shader.fragmentShader = `uniform sampler2D houseDepth; uniform vec2 houseSize; uniform float houseOn;\n${shader.fragmentShader}`.replace("void main() {",
          "void main() {\n if (houseOn > 0.5 && gl_FragCoord.z > texture2D(houseDepth, gl_FragCoord.xy / houseSize).r + 0.000004) discard;");
      };
      own.set(from, mine);
    }
    m.material = own.get(from);
  });
  scene.add(all);

  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let map = null, here = null, heading = 0, path = null, step = 0, gait = 0, stride = 0, mode = "new", clock = 0, legsLeft = 0, home = null, lift = 0;
  const enter = (next) => { mode = next; clock = 0; };
  function setOff() {
    legsLeft -= 1;
    const toBed = legsLeft <= 0;
    path = map.wander(here, 9, toBed) || map.wander(here, 0, toBed);
    if (!path) return enter("look");
    if (toBed) home = path[path.length - 1];
    step = 1;
    enter("walk");
  }
  function pose() {
    const down = mode === "lie" ? min(1, clock / 0.7) : mode === "rise" ? 1 - min(1, clock / 0.7) : 0, asleep = mode === "sleep", s = sin(gait), far = 0.5 * stride;
    body.visible = !asleep;
    sleeper.visible = asleep;
    legs.forEach(({ upper, lower }, k) => { // opposite corners move together
      const swing = (k === 0 || k === 3 ? 1 : -1), back = k > 1, forward = cos(gait) * swing;
      upper.rotation.x = -s * swing * far + down * (back ? -1.1 : -1.2);
      lower.rotation.x = max(0, forward) * 0.85 * stride + (back ? 0.12 : 0) + down * (back ? 1.9 : 1.2);
    });
    body.position.y = abs(s) * 0.05 * stride - down * 0.62;
    body.rotation.z = s * 0.025 * stride;
    const looking = mode === "look" ? sin(clock * 1.7) : 0;
    head.rotation.set(sin(gait * 2) * 0.05 * stride + down * 0.35, looking * 0.6, looking * 0.12);
    tail.rotation.set(-0.25 - down * 0.8, 0, sin((mode === "look" ? clock * 11 : gait * 1.5)) * (mode === "look" ? 0.55 : 0.3) * (1 - down));
    ears.forEach((e, k) => { e.rotation.z = (k ? 1 : -1) * (0.12 + abs(s) * 0.14 * stride); });
    root.position.set(here[0], 0.1 + lift, here[1]);
    root.rotation.y = heading;
    under.position.y = 0.12 + (lift / 0.26) * 0.2 - lift; // on the floor, or on the bed's cushion
    under.visible = !asleep;
    place.visible = Boolean(home);
    if (home) place.position.set(home[0], 0.05, home[1]);
  }
  /** Moves him on by `dt` seconds. Returns how long he will now lie still, or 0 while he is up. */
  function move(dt) {
    if (!map) return 1;
    clock += dt;
    if (mode === "new") { legsLeft = calm ? 1 : 3; setOff(); if (calm && home) { here = [...home]; enter("sleep"); } }
    if (mode === "walk") {
      const goal = path[path.length - 1], left = hypot(goal[0] - here[0], goal[1] - here[1]), speed = PACE * min(1, 0.25 + clock * 1.5, 0.3 + left);
      let go = speed * dt;
      while (go > 0 && step < path.length) {
        const [x, y] = path[step], far = hypot(x - here[0], y - here[1]);
        if (far <= go) { here = [x, y]; go -= far; step++; } else { here = [here[0] + ((x - here[0]) * go) / far, here[1] + ((y - here[1]) * go) / far]; go = 0; }
      }
      const [x, y] = path[min(step, path.length - 1)];
      if (hypot(x - here[0], y - here[1]) > 0.05) {
        const want = atan2(x - here[0], y - here[1]), off = atan2(sin(want - heading), cos(want - heading));
        heading += off * min(1, dt * 6);
      }
      gait += (speed * dt * 2 * PI) / 2.6;
      stride = min(1, stride + dt * 4);
      if (step >= path.length) enter(legsLeft > 0 ? "look" : "circle");
    } else if (mode === "circle") { // once around, as dogs do
      const turned = min(1, clock / 1.9);
      heading += (dt / 1.9) * 2 * PI * (turned < 1 ? 1 : 0);
      gait += dt * 6;
      stride = 0.45;
      if (turned >= 1) enter("lie");
    } else {
      stride = max(0, stride - dt * 5);
      if (mode === "look" && clock > 2.6) setOff();
      else if (mode === "lie" && clock > 0.7) enter("sleep");
      else if (mode === "rise" && clock > 0.7) { legsLeft = 2 + floor(random() * 2); setOff(); }
    }
    const onBed = home ? max(0, min(1, (1.7 - hypot(home[0] - here[0], home[1] - here[1])) / 0.5)) : 0;
    lift = onBed * 0.26;
    pose();
    return mode === "sleep" ? (calm ? Infinity : 35 + random() * 40) : 0;
  }
  return {
    scene, all, move,
    wake() { if (mode === "sleep") enter("rise"); },
    setMap(rooms, obstacles) {
      map = makeMap(rooms, obstacles);
      if (here) return;
      const start = rooms.find((r) => r.kind === "living" && r.id === "living") || rooms[0], [x, y, w, d] = start.rect;
      here = [x + w / 2, y + d / 2];
      const way = map.wander(here, 0, false);
      if (way) here = way[0];
    },
    /** The spot for his name, above his head. */
    top: () => new THREE.Vector3(here ? here[0] : 0, mode === "sleep" ? 1.7 : 3.2, here ? here[1] : 0),
    asleep: () => mode === "sleep",
    setShadow(strength) { under.material.uniforms.strength.value = 0.42 * strength; underBed.material.uniforms.strength.value = 0.42 * strength; },
    dispose() {
      own.forEach((m) => m.dispose());
      all.traverse((m) => { m.geometry?.dispose(); if (m.material?.isShaderMaterial) m.material.dispose(); });
    },
  };
}

export { createPet, makeMap };
