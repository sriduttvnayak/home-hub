/* The 3D house in Ops-Center: rooms seen from above, tall walls behind and low walls in front, with the devices standing in them.
   Draws only when something changed or a finger turns the house. Then it averages many pictures, each lit from another
   direction, for about a second, which gives the soft shadows; after that it costs no power. */
import { THREE, group, dropSurfaces, picture, box, tube, ball, slab, framed, curtain, placed, join, surface, dice } from "./house-shapes.js";
import { ITEMS, BUILT_IN, furniture, deviceModel } from "./house-furniture.js";
import { createPet } from "./house-pet.js";

const LOW = 3.2, TALL = 7.4, WALL_W = 0.42; // feet, like every size here
const TILES = { "hex-floor": "hextile", "gray-floor": "graytile", "stone-floor": "stonetile" }; // items in house.yaml that change a room's floor
const FLOORS = { bath: "bluetile", kitchen: "cream", garage: "concrete" }; // everything else has planks
const SHARP = 32; // from this many on, the averaged picture alone is shown
const LABEL = { vacuum: 3.4, thermostat: 5.2 }; // how high a name floats: these two share a wall
const PASSES = 84; // pictures averaged into the finished one
const SUN = 2.2, SKY = 2.25; // warm key sunlight and cool skylight from all around
let cachedSnap = null; // { key, url } of the last finished high-quality render, reused across tab switches for zero-GPU reopen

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

/** Splits a wall piece where it turns from an inner into an outer wall. `side` is the way an outer wall faces: n, s, e, w or "". */
function facing([x1, y1, x2, y2], rooms) {
  const flat = y1 === y2, from = flat ? x1 : y1, to = flat ? x2 : y2, at = flat ? y1 : x1;
  const inside = (x, y) => rooms.some(({ rect: [a, b, w, d] }) => x > a && x < a + w && y > b && y < b + d);
  const cuts = rooms.flatMap(({ rect: [a, b, w, d] }) => (flat ? [a, a + w] : [b, b + d])).filter((c) => c > from + 0.05 && c < to - 0.05);
  const out = [];
  [from, ...cuts.sort((a, b) => a - b), to].reduce((a, b) => {
    if (b - a < 0.01) return a;
    const m = (a + b) / 2, before = flat ? inside(m, at - 0.3) : inside(at - 0.3, m), after = flat ? inside(m, at + 0.3) : inside(at + 0.3, m);
    const side = before === after ? "" : flat ? (after ? "n" : "s") : after ? "w" : "e", last = out[out.length - 1];
    if (last && last.side === side) last.to = b;
    else out.push({ side, from: a, to: b, at, flat });
    return b;
  });
  return out;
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

/** One stretch of wall, or the part of it above and below an opening. */
const stretch = ({ from, to, at, flat }, low, high, name = "wall", thick = WALL_W, over = WALL_W) => {
  const long = to - from + over, mid = (from + to) / 2;
  return box(flat ? long : thick, high - low, flat ? thick : long, name, flat ? mid : at, flat ? at : mid, low, name === "glass" ? 0 : 0.02);
};
const post = (o, where, low, high, w = 0.14, thick = 0.24) => box(o.flat ? w : thick, high - low, o.flat ? thick : w, "trim", o.flat ? where : o.at, o.flat ? o.at : where, low, 0.03);

/** A window or sliding glass door, from its sill up to `head`, in a wall of height `wall`. */
function glazing(o, sill, head, wall) {
  const { from, to } = o, parts = [stretch(o, sill + 0.05, head - 0.05, "glass", 0.06, 0)];
  if (sill > 0.3) parts.push(stretch(o, 0, sill, "wall", WALL_W, 0), stretch(o, sill, sill + 0.1, "trim", WALL_W + 0.3, 0.1));
  else parts.push(stretch(o, 0, sill, "steel", 0.3, 0));
  if (wall > head) parts.push(stretch(o, head, wall, "wall", WALL_W, 0));
  parts.push(stretch(o, head - 0.14, head, "trim", 0.26, 0));
  if (sill < 0.3) { // small panes
    const n = Math.round((to - from) / 0.95), rows = Math.round((head - sill) / 1.05);
    for (let i = 1; i < n; i++) parts.push(post(o, from + ((to - from) * i) / n, sill, head, 0.05, 0.1));
    for (let i = 1; i < rows; i++) parts.push(stretch(o, sill + ((head - sill) * i) / rows - 0.025, sill + ((head - sill) * i) / rows + 0.025, "trim", 0.1, 0));
  }
  for (const where of [from + 0.07, (from + to) / 2, to - 0.07]) parts.push(post(o, where, sill, head));
  return parts;
}
const TURNS = { n: 0, e: 90, s: 180, w: 270 }; // things on an outer wall have their back to it
/** Curtains beside a window in a tall outer wall. */
function drapes({ from, to, flat, at }, side, low) {
  const long = to - from, high = 6.75, rod = tube(0.05, 0.05, long + 1.8, "brass", 0, 0, high - long / 2 - 0.9, [0, 0, Math.PI / 2]);
  const parts = [rod, ...[-1, 1].flatMap((s) => curtain(0.95, low, high).map((m) => { m.position.x += (s * (long + 0.7)) / 2; return m; }))];
  const off = side === "n" || side === "w" ? 0.42 : -0.42;
  return placed(parts, flat ? (from + to) / 2 : at + off, flat ? at + off : (from + to) / 2, TURNS[side]);
}
/** What fills a doorway in a tall outer wall: a paneled door, or a garage door when it is that wide. */
function entrance(o, side) {
  const { from, to, flat, at } = o, head = 6.7, wide = to - from > 9, parts = [stretch(o, head, TALL, "wall", WALL_W, 0)];
  if (to - from > 5 && !wide) return parts; // an open passage
  parts.push(stretch(o, 0, head, wide ? "lacquer" : "oak", 0.18, 0));
  const inward = side === "n" || side === "w" ? 0.12 : -0.12, rows = wide ? [0.3, 1.9, 3.5, 5.1] : [0.5, 3.6], across = wide ? 6 : 2, step = (to - from) / across;
  for (const y of rows) {
    for (let i = 0; i < across; i++) {
      const panel = { from: from + i * step + 0.2, to: from + (i + 1) * step - 0.2, flat, at: at + inward };
      parts.push(stretch(panel, y, y + (wide ? 1.3 : 2.6), wide ? "trim" : "oak", 0.1, 0));
    }
  }
  if (!wide) parts.push(box(0.16, 0.16, 0.16, "brass", flat ? to - 0.3 : at + inward * 2, flat ? at + inward * 2 : to - 0.3, 3.1, 0.07));
  return parts;
}

const QUAD = "varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }";
/** The two flat steps after drawing: add one picture to the average, and show the result with natural contrast. */
function darkroom(renderer) {
  const lens = new THREE.Camera(), sheet = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), paper = new THREE.Scene().add(sheet);
  sheet.frustumCulled = false;
  const add = new THREE.ShaderMaterial({
    vertexShader: QUAD, fragmentShader: "uniform sampler2D one; varying vec2 at; void main() { gl_FragColor = texture2D(one, at); }",
    uniforms: { one: { value: null } }, depthTest: false, depthWrite: false, toneMapped: false,
    blending: THREE.CustomBlending, blendSrc: THREE.ConstantAlphaFactor, blendDst: THREE.OneMinusConstantAlphaFactor,
  });
  const print = new THREE.ShaderMaterial({
    vertexShader: QUAD,
    fragmentShader: `uniform sampler2D quick, fine; uniform float share; varying vec2 at;
      void main() {
        vec4 c = mix(texture2D(quick, at), texture2D(fine, at), share);
        gl_FragColor = vec4(c.rgb / max(c.a, 0.001), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        // Gentle architectural micro-contrast & color richness in the final print pass
        float luma = dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722));
        vec3 vivid = mix(vec3(luma), gl_FragColor.rgb, 1.07);
        vec3 crisp = mix(vivid, vivid * vivid * (3.0 - 2.0 * vivid), 0.14);
        float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5; // hides steps in soft shadows
        gl_FragColor = vec4(clamp(crisp + grain / 200.0, 0.0, 1.0) * c.a, c.a);
      }`,
    uniforms: { quick: { value: null }, fine: { value: null }, share: { value: 0 } }, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
  });
  const run = (material, target) => {
    sheet.material = material;
    renderer.setRenderTarget(target);
    renderer.autoClear = false;
    renderer.render(paper, lens);
    renderer.autoClear = true;
  };
  return {
    add(one, sum, n) { add.uniforms.one.value = one.texture; add.blendAlpha = 1 / n; run(add, sum); },
    print(quick, fine, share) {
      Object.assign(print.uniforms.quick, { value: quick.texture });
      Object.assign(print.uniforms.fine, { value: fine.texture });
      print.uniforms.share.value = share;
      run(print, null);
    },
    dispose() { add.dispose(); print.dispose(); sheet.geometry.dispose(); },
  };
}

/** What the picture is drawn from. Status is left out: a device update only changes the labels, and the picture follows when the tab is next opened. */
const layoutKey = (house, devices) => JSON.stringify([house, devices.filter((d) => house.rooms.some((r) => r.id === d.room)).map((d) => [d.mac, d.room, d.at, d.turn])
  .sort((a, b) => (a[0] < b[0] ? -1 : 1))]);

function labelOf(v) {
  const extra = !v.online ? "Offline" : v.is_on != null ? (v.is_on ? "On" : "Off") : v.group === "air" ? v.detail : "";
  return { text: extra ? `${v.name} · ${extra}` : v.name, className: `house-device${v.online ? "" : " is-off"}${v.is_on ? " is-on" : ""}` };
}

/** `host` is the element to fill; `onPick(device)` runs when a device's label is tapped. Throws where WebGL is missing. */
function createHouse(host, onPick) {
  const renderer = new THREE.WebGLRenderer({ alpha: true });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 0);
  const snapImg = document.createElement("img");
  snapImg.alt = "";
  snapImg.style.cssText = "position:absolute;inset:0;width:100%;height:100%;object-fit:fill;pointer-events:none;display:none;";
  const labels = document.createElement("div");
  labels.className = "house-labels";
  host.replaceChildren(renderer.domElement, snapImg, labels);

  const film = (samples) => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples });
  const quick = film(4), one = film(0), sum = film(0), room = darkroom(renderer);
  sum.depthBuffer = false;
  one.depthTexture = new THREE.DepthTexture(1, 1); // tells what stands in front of the dog

  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(30, 1, 1, 500);
  const lamp = (color) => {
    const light = new THREE.DirectionalLight(color, 0);
    light.castShadow = true;
    light.shadow.mapSize.set(2048, 2048);
    light.shadow.normalBias = 0.025;
    light.shadow.bias = -0.00025;
    scene.add(light, light.target);
    return light;
  };
  const sun = lamp("#ffecd0"), sky = lamp("#dcebff");
  const fill = new THREE.HemisphereLight("#f4f8ff", "#b89f82", 0.52), dome = new THREE.HemisphereLight("#e8f2ff", "#000000", SKY / 2);
  scene.add(fill, dome);
  { // HDR studio softboxes so chrome, brass, glass, ceramic, and polished wood catch crisp reflections
    const studio = new THREE.Scene(), glow = (color, strength, w, h, x, y, z) => {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(strength), side: THREE.DoubleSide })
      );
      m.position.set(x, y, z);
      m.lookAt(0, 0, 0);
      studio.add(m);
    };
    studio.background = new THREE.Color("#525c6e");
    glow("#fff4e0", 2.8, 10, 6, -7, 8, 5);
    glow("#cfe4ff", 2.0, 9, 6, 8, 7, -4);
    glow("#ffffff", 3.2, 4, 8, 0, 10, 2);
    glow("#4a443c", 0.8, 30, 30, 0, -6, 0);
    const maker = new THREE.PMREMGenerator(renderer);
    scene.environment = maker.fromScene(studio, 0.04).texture;
    scene.environmentIntensity = 0.52;
    maker.dispose();
    studio.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
  }

  let home = null, people = null, sides = {}, tags = [], corners = [], reach = 1, turn = 0.65, tilt = 0.59, frame = 0, pause = 0, passes = 0, shape = "", shown = "";
  const look = { depth: { value: one.depthTexture }, size: { value: new THREE.Vector2(1, 1) }, on: { value: 0 } }, petName = document.createElement("span");
  petName.className = "house-device house-pet";
  let pet = null, petCalled = "", petAwake = true, petRest = 0, walls = [], stood = "";
  let fish = null, motionFrame = 0, petLast = 0, fishLast = 0, animated = false;

  function drop(part) {
    if (!part) return;
    scene.remove(part);
    part.traverse((o) => o.geometry?.dispose());
  }

  function tag(x, y, z, device) {
    const one = { el: document.createElement("button"), at: new THREE.Vector3(x, y, z), device };
    write(one);
    one.el.addEventListener("click", () => onPick(one.device));
    labels.append(one.el);
    tags.push(one);
  }
  function write({ el, device }) {
    const { text, className } = labelOf(device);
    el.className = className;
    el.textContent = text; // device names come from the devices themselves, so never as HTML
  }

  /** Points a light at the house from a direction given by its height (0 to 1) and its angle around the house. */
  function aim(light, height, angle) {
    const flat = Math.sqrt(1 - height * height) * reach * 2;
    light.position.set(Math.sin(angle) * flat, height * reach * 2, Math.cos(angle) * flat);
  }

  const shift = [0, 0];
  /** Places the camera so that the visible house fills the view and sits in its middle, whatever its shape and from every side. */
  function frameHouse(w, h) {
    const eye = [Math.sin(turn) * Math.cos(tilt), Math.sin(tilt), Math.cos(turn) * Math.cos(tilt)], far = reach * 4;
    const behind = { n: eye[2] > 0.02, s: eye[2] < -0.02, w: eye[0] > 0.02, e: eye[0] < -0.02 }; // these outer walls stand behind the rooms
    for (const [side, { tall, low }] of Object.entries(sides)) {
      tall.visible = behind[side];
      low.visible = !behind[side];
    }
    camera.aspect = w / h;
    camera.zoom = 1;
    camera.position.set(...eye.map((v) => v * far));
    camera.lookAt(0, 0, 0);
    camera.clearViewOffset();
    camera.updateMatrixWorld();
    const seen = corners.filter((c) => !c.side || behind[c.side]).map((c) => c.at.clone().project(camera));
    const span = (k) => { const all = seen.map((p) => p[k]); return [Math.min(...all), Math.max(...all)]; };
    const [x1, x2] = span("x"), [y1, y2] = span("y");
    camera.zoom = Math.min(1.88 / (x2 - x1), 1.84 / (y2 - y1));
    shift[0] = ((x1 + x2) / 4) * camera.zoom * w;
    shift[1] = (-(y1 + y2) / 4) * camera.zoom * h;
    camera.setViewOffset(w, h, ...shift, w, h);
  }

  const snapKey = (w, h) => `${shown}|${w}x${h}|${turn.toFixed(3)}|${tilt.toFixed(3)}`;

  function placeLabels(w, h) {
    follow();
    for (const { el, at } of tags) {
      const p = at.clone().project(camera);
      el.style.transform = `translate(-50%, -100%) translate(${(((p.x + 1) / 2) * w).toFixed(1)}px, ${(((1 - p.y) / 2) * h).toFixed(1)}px)`;
      el.style.zIndex = String(Math.round((1 - p.z) * 1e5));
    }
  }

  function draw() {
    frame = 0;
    passes = 0;
    clearTimeout(pause);
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) return;
    if (renderer.domElement.clientWidth !== w || renderer.domElement.clientHeight !== h) renderer.setSize(w, h);
    const dots = renderer.getPixelRatio();
    if (one.width !== Math.floor(w * dots) || one.height !== Math.floor(h * dots)) { // a depth picture cannot change its size
      one.depthTexture.dispose();
      one.depthTexture = look.depth.value = new THREE.DepthTexture(Math.floor(w * dots), Math.floor(h * dots));
    }
    for (const target of [quick, one, sum]) target.setSize(Math.floor(w * dots), Math.floor(h * dots));
    frameHouse(w, h);

    // Reuse the cached finished render across tab switches: instant sharp display and zero GPU passes until dragged or animated
    const hasSnap = Boolean(cachedSnap && cachedSnap.key === snapKey(w, h));
    if (hasSnap && !grip && !animated) {
      snapImg.src = cachedSnap.url;
      snapImg.style.display = "block";
      placeLabels(w, h);
      return;
    }
    if (hasSnap && !grip && animated) {
      snapImg.src = cachedSnap.url;
      snapImg.style.display = "block";
    } else {
      snapImg.style.display = "none";
    }

    aim(sun, 0.8, turn - 1);
    aim(sky, 0.99, 0);
    look.size.value.set(one.width, one.height);
    look.on.value = 0;
    if (pet) { pet.setShadow(0); scene.add(pet.all); } // while turning he is simply part of the scene
    if (fish) scene.add(fish.all);
    sun.intensity = SUN;
    sky.intensity = 0;
    sky.shadow.autoUpdate = !sky.shadow.map; // unused while turning, but it must exist
    dome.intensity = SKY / 2; // the same light as all the sky directions together, only without their shadows
    renderer.setRenderTarget(quick);
    renderer.render(scene, camera);
    if (pet) pet.scene.add(pet.all);
    if (fish) fish.scene.add(fish.all);
    room.print(quick, sum, 0);
    placeLabels(w, h);
    pause = setTimeout(() => { frame = frame || requestAnimationFrame(refine); }, 90); // wait for the finger to rest
  }

  /** Shows the averaged picture, with the dog and pond fish on top. */
  function compose() {
    const share = Math.min(1, Math.max(0, (passes - 10) / (SHARP - 10)));
    room.print(quick, sum, share);
    if ((!pet && !fish) || !share) return;
    look.on.value = 1;
    camera.updateMatrixWorld();
    renderer.autoClear = false;
    if (fish) renderer.render(fish.scene, camera);
    if (pet) {
      pet.setShadow(share);
      renderer.render(pet.scene, camera);
    }
    renderer.autoClear = true;
    follow();
  }
  function stopMotion() {
    cancelAnimationFrame(motionFrame);
    motionFrame = 0;
    clearTimeout(petRest);
    petRest = 0;
  }
  function follow() {
    if (!pet) return;
    const w = host.clientWidth, h = host.clientHeight, at = pet.top();
    const p = new THREE.Vector3(at.x - middle[0], at.y, at.z - middle[1]).project(camera);
    petName.textContent = pet.asleep() ? `${petCalled} · zzz` : petCalled;
    petName.style.transform = `translate(-50%, -100%) translate(${(((p.x + 1) / 2) * w).toFixed(1)}px, ${(((1 - p.y) / 2) * h).toFixed(1)}px)`;
  }
  /** Single opt-in motion loop: fish (~16 fps) + awake dog (~30 fps), calling compose() at most once per frame. */
  function tickMotion(now) {
    motionFrame = 0;
    if (!animated) return;
    let movedAny = false;
    if (fish && now - fishLast >= 60) {
      const dt = Math.min(0.12, (now - fishLast) / 1000);
      fishLast = now;
      if (!grip && passes >= SHARP) {
        fish.move(dt);
        movedAny = true;
      }
    }
    if (pet && petAwake && now - petLast >= 30) {
      const dt = Math.min(0.1, (now - petLast) / 1000);
      petLast = now;
      if (!grip && passes >= SHARP) {
        const nap = pet.move(dt);
        movedAny = true;
        if (nap) {
          petAwake = false;
          if (nap < 1e6) {
            clearTimeout(petRest);
            petRest = setTimeout(() => {
              petRest = 0;
              if (!animated || !pet) return;
              petAwake = true;
              pet.wake();
              ensureMotion();
            }, nap * 1000);
          }
        }
      }
    }
    if (movedAny && passes >= PASSES) compose(); // before that, every refined picture shows them anyway
    if (animated && (fish || (pet && petAwake))) motionFrame = requestAnimationFrame(tickMotion);
  }
  function ensureMotion() {
    if (!animated || motionFrame || (!fish && !(pet && petAwake))) return;
    petLast = fishLast = typeof performance !== "undefined" ? performance.now() : Date.now();
    motionFrame = requestAnimationFrame(tickMotion);
  }
  function setAnimated(on) {
    const next = Boolean(on);
    if (next === animated) return;
    animated = next;
    if (!animated) {
      stopMotion();
      const w = host.clientWidth, h = host.clientHeight;
      if (passes >= PASSES && w && h) {
        compose();
        try {
          cachedSnap = { key: snapKey(w, h), url: renderer.domElement.toDataURL("image/png") };
        } catch {
          /* ignore canvas export errors in restricted environments */
        }
      }
      return;
    }
    if (pet && !petAwake) {
      clearTimeout(petRest);
      petRest = 0;
      petAwake = true;
      pet.wake();
    }
    ensureMotion();
    if (passes < PASSES) redraw();
    else {
      snapImg.style.display = "none";
      compose();
    }
  }

  function refine() {
    frame = 0;
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) return;
    if (passes < PASSES) { // one a frame, so a finger can take over at any moment
      const n = ++passes, a = (n * 0.7548776662) % 1, b = (n * 0.5698402910) % 1, c = (n * 0.6180339887) % 1; // evenly spread, never repeating
      aim(sun, 0.8 + (a - 0.5) * 0.2, turn - 1 + (b - 0.5) * 0.34);
      aim(sky, 0.1 + 0.89 * a, b * 2 * Math.PI);
      sun.intensity = SUN;
      sky.intensity = SKY;
      sky.shadow.autoUpdate = true;
      dome.intensity = 0;
      camera.setViewOffset(w, h, shift[0] + c - 0.5, shift[1] + ((n * 0.3819660113) % 1) - 0.5, w, h); // a hair's width off each time, for smooth edges
      renderer.setRenderTarget(one);
      renderer.render(scene, camera);
      room.add(one, sum, n);
    }
    camera.setViewOffset(w, h, ...shift, w, h);
    if (passes >= SHARP && snapImg.style.display !== "none") snapImg.style.display = "none";
    compose();
    if (passes === PASSES) {
      try {
        cachedSnap = { key: snapKey(w, h), url: renderer.domElement.toDataURL("image/png") };
      } catch {
        /* ignore canvas export errors in restricted environments */
      }
      ensureMotion();
    }
    if (passes < PASSES) frame = requestAnimationFrame(refine);
  }
  const redraw = () => {
    if (passes) { cancelAnimationFrame(frame); frame = 0; passes = 0; }
    frame = frame || requestAnimationFrame(draw);
  };

/** Peanut-shaped backyard koi pond with river-stone coping, deep basin, reflective water, lily pads & koi. */
function buildPond({ at: [px, py], length = 13.5, width = 5.6, turn = 0 }) {
  const rand = dice(4207);
  const hl = length / 2, hw = width / 2, N = 40;
  // Parametric peanut curve: two full lobes with a gentle waist pinch in the middle
  const outline = (scale = 1) => {
    const pts = [];
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2;
      const s = Math.sin(a), c = Math.cos(a);
      const waist = 1 - 0.34 * Math.exp(-3.5 * s * s);
      pts.push(new THREE.Vector2(c * hw * waist * scale, s * hl * scale));
    }
    return pts;
  };
  const flatShape = (pts, matName, y, depth = 0.08) => {
    const shape = new THREE.Shape(pts);
    const geom = depth > 0
      ? new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 8 })
      : new THREE.ShapeGeometry(shape);
    geom.rotateX(-Math.PI / 2); // +Z normal -> +Y (facing upward toward camera)
    const mesh = new THREE.Mesh(geom, surface(matName));
    mesh.position.y = y;
    mesh.receiveShadow = true;
    mesh.castShadow = matName !== "pondwater";
    return mesh;
  };
  const parts = [
    flatShape(outline(1.06), "stone", -0.50, 0.20),      // outer flagstone ledge (-0.50..-0.30)
    flatShape(outline(0.92), "pondbasin", -0.48, 0.20),  // dark deep basin (-0.48..-0.28)
    flatShape(outline(0.93), "pondwater", -0.20, 0),     // glossy translucent water surface (-0.20)
  ];
  // Natural river stones ringing the peanut perimeter
  const rim = outline(0.99);
  for (let i = 0; i < rim.length; i += 2) {
    const pt = rim[i], r = 0.28 + rand() * 0.22;
    const stone = ball(r, i % 4 === 0 ? "stone" : "riverstone", pt.x, pt.y, -0.46, 0.5 + rand() * 0.2);
    stone.scale.x = 0.85 + rand() * 0.4;
    stone.scale.z = 0.85 + rand() * 0.4;
    parts.push(stone);
  }
  // Stepped rock waterfall on the north-west edge (closest to the plant in Guest b/r), facing into the pond
  const wx = -hw * 0.52, wz = -hl * 0.78;
  // Back/side stacked boulders rising ~1.7 ft above water (behind the water stream so they never cover it)
  for (const [dx, dz, rr, ry, sq] of [
    [-0.58, -0.58, 0.88, -0.42, 1.05], // tall back rock (top ~1.43)
    [-0.12, -0.72, 0.72, -0.42, 0.95], // north flank boulder (top ~0.95)
    [-0.78, -0.12, 0.68, -0.42, 0.90], // west flank boulder (top ~0.80)
    [-0.42, -0.42, 0.66, 0.62, 0.75],  // upper spillway cap rock (top ~1.61)
    [-0.20, -0.26, 0.54, 0.08, 0.70],  // mid step boulder
    [-0.04, -0.12, 0.44, -0.35, 0.60], // lower step ledge
  ]) {
    parts.push(ball(rr, "riverstone", wx + dx, wz + dz, ry, sq));
  }
  // Three-tier bright cascading water sheet pouring down the pond-facing front (+x, +z) into frothy splash rings
  parts.push(
    box(0.62, 0.09, 0.74, "waterfall", wx - 0.16, wz - 0.16, 1.05, 0.02, [0.58, -0.78, 0]),
    box(0.72, 0.09, 0.82, "waterfall", wx + 0.04, wz + 0.04, 0.52, 0.02, [0.76, -0.78, 0]),
    box(0.82, 0.09, 0.86, "waterfall", wx + 0.24, wz + 0.24, 0.04, 0.02, [0.88, -0.78, 0]),
    tube(0.64, 0.72, 0.03, "foam", wx + 0.50, wz + 0.50, -0.19),
    tube(0.36, 0.42, 0.045, "foam", wx + 0.44, wz + 0.44, -0.175),
    ball(0.12, "foam", wx + 0.34, wz + 0.40, -0.16, 0.7),
    ball(0.10, "foam", wx + 0.56, wz + 0.38, -0.16, 0.7),
  );
  // Floating lily pads + one pink blossom (fish are animated in their own lightweight overlay scene)
  for (const [lx, lz, lr] of [[-hw * 0.22, hl * 0.35, 0.42], [-hw * 0.36, hl * 0.5, 0.32], [hw * 0.2, -hl * 0.12, 0.36], [hw * 0.26, hl * 0.48, 0.3]]) {
    parts.push(tube(lr, lr, 0.03, "leaf", lx, lz, -0.195));
  }
  parts.push(ball(0.14, "coral", -hw * 0.22, hl * 0.35, -0.17, 0.7));
  // Ornamental grass tufts along the outer rim
  for (const [gx, gz] of [[hw * 0.92, hl * 0.65], [hw * 0.95, -hl * 0.68], [hw * 0.75, 0.1]]) {
    for (let k = 0; k < 5; k++) {
      parts.push(tube(0.03, 0.07, 0.7 + rand() * 0.45, "fern", gx + (rand() - 0.5) * 0.35, gz + (rand() - 0.5) * 0.35, -0.45, [(rand() - 0.5) * 0.35, 0, (rand() - 0.5) * 0.35]));
    }
  }
  return placed(parts, px, py, turn);
}

  function build({ rooms, doors, windows, glass_doors: glassDoors, pond }) {
    drop(home);
    const right = Math.max(...rooms.map(({ rect: r }) => r[0] + r[2]), pond ? pond.at[0] + pond.width / 2 + 1 : -Infinity);
    const bottom = Math.max(...rooms.map(({ rect: r }) => r[1] + r[3]), pond ? pond.at[1] + pond.length / 2 + 1 : -Infinity);
    const left = Math.min(...rooms.map(({ rect: r }) => r[0]), pond ? pond.at[0] - pond.width / 2 - 1 : Infinity);
    const top = Math.min(...rooms.map(({ rect: r }) => r[1]), pond ? pond.at[1] - pond.length / 2 - 1 : Infinity);
    const middle = [(left + right) / 2, (top + bottom) / 2], pos = [-middle[0], 0, -middle[1]];
    reach = Math.hypot(right - left, bottom - top) / 2 + 3;
    const base = [], outer = { n: [[], []], s: [[], []], e: [[], []], w: [[], []] }; // each way: the tall version and the low one
    corners = [];
    const corner = (x, y, up, side) => corners.push({ side, at: new THREE.Vector3(x - middle[0], up, y - middle[1]) });
    if (pond) {
      base.push(buildPond(pond));
      for (const [a, b] of [
        [pond.at[0] - pond.width / 2, pond.at[1] - pond.length / 2],
        [pond.at[0] + pond.width / 2, pond.at[1] + pond.length / 2],
      ]) corner(a, b, -0.4);
    }

    for (const { kind, furniture: own, rect: [x, y, w, d] } of rooms) {
      for (const [a, b] of [[x, y], [x + w, y], [x, y + d], [x + w, y + d]]) { corner(a, b, -0.5); corner(a, b, LOW); }
      base.push(slab(x, y, w, d, own.map((f) => TILES[f.item]).find(Boolean) || FLOORS[kind] || "planks", 0.01), box(w + 0.6, 0.5, d + 0.6, "plinth", x + w / 2, y + d / 2, -0.5, 0));
      const door = doors.find(([x1, y1, x2, y2]) => (x1 === x2 && (Math.abs(x1 - x) < 0.05 || Math.abs(x1 - x - w) < 0.05) && y1 >= y - 0.05 && y2 <= y + d + 0.05));
      const doorSide = door && (door[1] + door[3]) / 2 > y + d / 2 ? 1 : -1;
      base.push(...(own.length
        ? own.filter((f) => f.item in ITEMS).map((f) => placed(ITEMS[f.item](), x + f.at[0], y + f.at[1], f.turn))
        : [placed([new THREE.Group(), ...furniture(kind, w, d, doorSide)], x + w / 2, y + d / 2)]));
    }
    // Built-in pieces go with the wall at their back
    const wayOf = (turned) => Object.keys(TURNS).find((side) => TURNS[side] === (((turned || 0) % 360) + 360) % 360);
    for (const { furniture: own, rect: [x, y] } of rooms) {
      for (const f of own.filter((v) => v.item in BUILT_IN)) {
        const way = wayOf(f.turn), versions = way ? outer[way] : [base, []];
        [TALL - 0.15, LOW].forEach((high, i) => {
          const parts = BUILT_IN[f.item](high);
          if (parts.length) versions[i].push(placed(parts, x + f.at[0], y + f.at[1], f.turn));
        });
      }
    }
    // "accent-wall" paints the room's side of the outer wall at its back
    for (const { furniture: own, rect: [x, y, w, d] } of rooms) {
      for (const f of own.filter((v) => v.item === "accent-wall")) {
        const way = wayOf(f.turn), flat = way === "n" || way === "s", at = { n: y, s: y + d, w: x, e: x + w }[way];
        if (!way) continue;
        const [from, to] = flat ? [x, x + w] : [y, y + d], face = { flat, at: at + (way === "n" || way === "w" ? 0.235 : -0.235) };
        const holes = [...windows, ...glassDoors, ...doors].filter(([x1, y1, x2, y2]) => (flat ? y1 === y2 && Math.abs(y1 - at) < 0.05 : x1 === x2 && Math.abs(x1 - at) < 0.05))
          .map(([x1, y1, x2, y2]) => (flat ? [Math.min(x1, x2), Math.max(x1, x2)] : [Math.min(y1, y2), Math.max(y1, y2)])).filter(([a, b]) => a >= from && b <= to).sort((a, b) => a[0] - b[0]);
        [[TALL, 2.45, 6.35], [LOW, 1.25, LOW]].forEach(([high, sill, head], i) => {
          const coat = (a, b, low, top) => { if (b - a > 0.05 && top > low) outer[way][i].push(stretch({ ...face, from: a, to: b }, low, top, "midnight", 0.05, 0)); };
          let start = from + WALL_W / 2;
          for (const [a, b] of holes) {
            coat(start, a, 0.35, high);
            coat(a, b, 0.35, sill);
            coat(a, b, head, high);
            start = b;
          }
          coat(start, to - WALL_W / 2, 0.35, high);
        });
      }
    }
    const wall = (o) => {
      if (!o.side) return base.push(stretch(o, 0, LOW), stretch(o, LOW, LOW + 0.05, "trim"));
      const [tall, low] = outer[o.side];
      tall.push(stretch(o, 0, TALL), stretch(o, TALL, TALL + 0.05, "trim"), stretch(o, 0, 0.35, "trim", WALL_W + 0.08, 0));
      low.push(stretch(o, 0, LOW), stretch(o, LOW, LOW + 0.05, "trim"));
      for (const end of [o.from, o.to]) corner(o.flat ? end : o.at, o.flat ? o.at : end, TALL, o.side);
    };
    for (const piece of wallPieces(rooms, [...doors, ...windows, ...glassDoors])) facing(piece, rooms).forEach(wall);
    const opening = ([x1, y1, x2, y2], fillTall, fillLow) => {
      const o = facing([Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)], rooms)[0];
      if (!o) return;
      if (!o.side) return base.push(...fillLow(o));
      outer[o.side][0].push(...fillTall(o), stretch(o, TALL, TALL + 0.05, "trim"));
      outer[o.side][1].push(...fillLow(o));
    };
    // house.yaml's "woven-shade" or "blinds" near a window hang there instead of curtains; "bare-window" keeps it plain
    const shades = rooms.flatMap(({ furniture: own, rect: [x, y] }) => own.filter((f) => ["woven-shade", "blinds", "bare-window"].includes(f.item)).map((f) => [x + f.at[0], y + f.at[1], f.item]));
    const dress = (p) => {
      const mid = (p.from + p.to) / 2, inward = p.side === "n" || p.side === "w" ? 0.34 : -0.34;
      const shade = shades.find(([x, y]) => Math.hypot(x - (p.flat ? mid : p.at), y - (p.flat ? p.at : mid)) < 2.5);
      if (shade) {
        const at = { ...p, at: p.at + inward };
        if (shade[2] === "bare-window") return [];
        if (shade[2] === "blinds") return [stretch(at, 6.3, 6.6, "trim", 0.2, 0.4), ...Array.from({ length: 21 }, (_, i) => stretch(at, 2.6 + i * 0.18, 2.75 + i * 0.18, "trim", 0.05, 0.2))];
        return [stretch(at, 2.55, 6.9, "reeds", 0.08, 0.4), stretch(at, 6.35, 6.95, "reeds", 0.16, 0.5)];
      }
      return p.to - p.from > 4 ? [drapes(p, p.side, 2.1)] : [];
    };
    const isBathWindow = (p) => {
      const mid = (p.from + p.to) / 2, step = p.side === "n" || p.side === "w" ? 0.3 : -0.3;
      const [ix, iy] = p.flat ? [mid, p.at + step] : [p.at + step, mid];
      return rooms.some(({ kind, rect: [x, y, w, d] }) => kind === "bath" && ix > x && ix < x + w && iy > y && iy < y + d);
    };
    for (const o of windows) {
      opening(
        o,
        (p) => (isBathWindow(p) ? glazing(p, 4.7, 6.3, TALL) : [...glazing(p, 2.5, 6.3, TALL), ...dress(p)]),
        (p) => (isBathWindow(p) ? [stretch(p, 0, LOW), stretch(p, LOW, LOW + 0.05, "trim")] : glazing(p, 1.3, LOW, LOW)),
      );
    }
    for (const o of glassDoors) opening(o, (p) => glazing(p, 0.12, 6.7, TALL), (p) => glazing(p, 0.12, LOW, LOW));
    for (const o of doors) opening(o, (p) => entrance(p, p.side), () => []);

    // Rooms without furniture of their own also get a picture on each outer wall that has space
    const empty = (x, y) => !rooms.some(({ rect: [a, b, w, d] }) => x > a && x < a + w && y > b && y < b + d), open = [...doors, ...windows, ...glassDoors];
    let hung = 0;
    for (const { kind, furniture: own, rect: [x, y, w, d] } of rooms) {
      if (own.length || !["bedroom", "office", "living", "dining"].includes(kind)) continue;
      for (const [side, px, py, ox, oy] of [["n", x + w / 2, y, 0, 1], ["s", x + w / 2, y + d, 0, -1], ["w", x, y + d / 2, 1, 0], ["e", x + w, y + d / 2, -1, 0]]) {
        const blocked = open.some(([x1, y1, x2, y2]) => (oy ? Math.abs(y1 - py) < 0.1 && y1 === y2 && Math.min(x1, x2) < px + 2.8 && Math.max(x1, x2) > px - 2.8
          : Math.abs(x1 - px) < 0.1 && x1 === x2 && Math.min(y1, y2) < py + 2.8 && Math.max(y1, y2) > py - 2.8));
        if (blocked || !empty(px - ox * 0.5, py - oy * 0.5)) continue;
        outer[side][0].push(placed(framed(3, 1.9, `art${hung++ % 3}`, 4.5), px + ox * 0.28, py + oy * 0.28, TURNS[side]));
      }
    }

    // Whatever is taller than a rug and lower than a table top is in the dog's way
    walls = [];
    const measured = new THREE.Box3();
    for (const parts of [base, ...Object.values(outer).map(([, low]) => low)]) {
      const all = group([new THREE.Group(), ...parts]);
      all.updateMatrixWorld(true);
      all.traverse((m) => {
        if (!m.isMesh) return;
        const { min, max } = measured.setFromObject(m);
        if (max.y > 0.25 && min.y < 2.2) walls.push([min.x, min.z, max.x, max.z]);
      });
    }

    home = group([join(group(base))]);
    sides = {};
    for (const [side, versions] of Object.entries(outer)) {
      const [tall, low] = versions.map((parts) => join(group([new THREE.Group(), ...parts])));
      sides[side] = { tall, low };
      home.add(tall, low);
    }
    home.position.set(...pos);
    scene.add(home);
    for (const light of [sun, sky]) {
      Object.assign(light.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: reach * 4 });
      light.shadow.camera.updateProjectionMatrix();
    }
    ground.scale.setScalar(reach * 2.6);
    return middle;
  }

  // The floor of the "studio": it only catches the house's shadow and fades out
  const fade = picture(1, 256, (c, s) => {
    const spot = c.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    spot.addColorStop(0, "#fff");
    spot.addColorStop(0.55, "#999");
    spot.addColorStop(1, "#000");
    c.fillStyle = spot;
    c.fillRect(0, 0, s, s);
  });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({ color: "#273144", roughness: 1, envMapIntensity: 0, transparent: true, alphaMap: fade, depthWrite: false }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.52;
  ground.receiveShadow = true;
  scene.add(ground);

/** Lightweight animated goldfish and rosy red minnows gliding inside the peanut-shaped pond. */
function createPondFish(pond, depthUniforms) {
  const fScene = new THREE.Scene();
  const warm = new THREE.DirectionalLight("#fff0da", SUN * 0.9);
  warm.position.set(-0.4, 0.9, 0.45);
  fScene.add(warm, new THREE.HemisphereLight("#ffffff", "#5a8a99", SKY * 0.55));

  const hl = (pond.length || 15) * 0.38, hw = (pond.width || 5.6) * 0.30;
  const ownMats = new Map();
  const depthMat = (name) => {
    if (!ownMats.has(name)) {
      const m = surface(name).clone();
      m.transparent = true;
      m.opacity = 0.88;
      m.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, { houseDepth: depthUniforms.depth, houseSize: depthUniforms.size, houseOn: depthUniforms.on });
        shader.fragmentShader = `uniform sampler2D houseDepth; uniform vec2 houseSize; uniform float houseOn;\n${shader.fragmentShader}`.replace(
          "void main() {",
          "void main() {\n if (houseOn > 0.5 && gl_FragCoord.z > texture2D(houseDepth, gl_FragCoord.xy / houseSize).r + 0.000004) discard;",
        );
      };
      ownMats.set(name, m);
    }
    return ownMats.get(name);
  };

  const makeSwimmer = (matName, r, lenScale, hasTail) => {
    const holder = new THREE.Group();
    const body = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 8), depthMat(matName));
    body.scale.set(1, 0.45, lenScale);
    holder.add(body);
    let tail = null;
    if (hasTail) {
      tail = new THREE.Mesh(new THREE.BoxGeometry(r * 0.28, r * 0.85, r * 1.35), depthMat(matName));
      tail.position.z = -r * lenScale * 1.05;
      holder.add(tail);
    }
    return { holder, tail };
  };

  // Swim paths stay comfortably inside the peanut lobes (waist pinch in the middle)
  const swimmers = [
    // 4 goldfish: slow graceful loops
    { ...makeSwimmer("goldfish", 0.11, 2.3, true), phase: 0.0, speed: 0.22, rx: hw * 0.72, rz: hl * 0.82, wig: 6.5, y: -0.23, dir: 1 },
    { ...makeSwimmer("goldfish", 0.10, 2.2, true), phase: 1.9, speed: 0.19, rx: hw * 0.62, rz: hl * 0.74, wig: 5.8, y: -0.24, dir: -1 },
    { ...makeSwimmer("goldfish", 0.095, 2.2, true), phase: 3.7, speed: 0.25, rx: hw * 0.55, rz: hl * 0.86, wig: 7.0, y: -0.235, dir: 1 },
    { ...makeSwimmer("goldfish", 0.105, 2.3, true), phase: 5.1, speed: 0.17, rx: hw * 0.68, rz: hl * 0.68, wig: 5.5, y: -0.245, dir: -1 },
    // 6 rosy red minnows: two small darting shoals
    { ...makeSwimmer("minnow", 0.055, 2.4, false), phase: 0.5, speed: 0.36, rx: hw * 0.60, rz: hl * 0.65, wig: 10.5, y: -0.22, dir: 1, ox: 0.0, oz: 0.0 },
    { ...makeSwimmer("minnow", 0.052, 2.4, false), phase: 0.68, speed: 0.36, rx: hw * 0.58, rz: hl * 0.63, wig: 11.0, y: -0.225, dir: 1, ox: 0.18, oz: -0.15 },
    { ...makeSwimmer("minnow", 0.050, 2.4, false), phase: 0.84, speed: 0.36, rx: hw * 0.56, rz: hl * 0.66, wig: 10.0, y: -0.22, dir: 1, ox: -0.15, oz: 0.14 },
    { ...makeSwimmer("minnow", 0.054, 2.4, false), phase: 3.2, speed: 0.33, rx: hw * 0.52, rz: hl * 0.72, wig: 10.2, y: -0.225, dir: -1, ox: 0.0, oz: 0.0 },
    { ...makeSwimmer("minnow", 0.050, 2.4, false), phase: 3.38, speed: 0.33, rx: hw * 0.50, rz: hl * 0.70, wig: 10.8, y: -0.22, dir: -1, ox: -0.16, oz: -0.12 },
    { ...makeSwimmer("minnow", 0.052, 2.4, false), phase: 3.55, speed: 0.33, rx: hw * 0.54, rz: hl * 0.68, wig: 10.4, y: -0.225, dir: -1, ox: 0.14, oz: 0.16 },
  ];

  // Animated waterfall drops and expanding splash ripples (driven in the same ~16 fps pass as the fish)
  const wLx = -(pond.width || 5.6) * 0.26, wLz = -(pond.length || 15) * 0.39;
  const drops = Array.from({ length: 7 }, (_, i) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.11 + (i % 3) * 0.03, 10, 8), depthMat(i % 2 ? "foam" : "waterfall"));
    m.scale.set(1.2, 0.7, 1.8);
    return { mesh: m, phase: i / 7, jitter: ((i * 37) % 10 - 4.5) * 0.035 };
  });
  const ripples = [0, 0.5].map((phase) => {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.28, 0.42, 24), depthMat("foam"));
    m.rotation.x = -Math.PI / 2;
    m.position.set(wLx + 0.48, -0.18, wLz + 0.48);
    return { mesh: m, phase };
  });

  const all = placed(
    [...swimmers.map((s) => s.holder), ...drops.map((d) => d.mesh), ...ripples.map((r) => r.mesh)],
    pond.at[0],
    pond.at[1],
    pond.turn || 0,
  );
  fScene.add(all);

  let elapsed = 0;
  const point = (s, t) => {
    const a = s.phase + t * s.speed * s.dir;
    const sinA = Math.sin(a), cosA = Math.cos(a);
    const waist = 1 - 0.34 * Math.exp(-3.5 * sinA * sinA);
    return [cosA * s.rx * waist + (s.ox || 0), sinA * s.rz + (s.oz || 0)];
  };

  function move(dt) {
    elapsed += dt;
    for (const s of swimmers) {
      const [x1, z1] = point(s, elapsed);
      const [x2, z2] = point(s, elapsed + 0.05);
      s.holder.position.set(x1, s.y, z1);
      s.holder.rotation.y = Math.atan2(x2 - x1, z2 - z1) + Math.sin(elapsed * s.wig + s.phase) * (s.tail ? 0.05 : 0.08);
      if (s.tail) s.tail.rotation.y = Math.sin(elapsed * s.wig + s.phase) * 0.42;
    }
    for (const d of drops) {
      const p = (elapsed * 1.15 + d.phase) % 1; // falls from spillway (y=1.18) down into splash pool (y=-0.18)
      const x = wLx - 0.16 + p * 0.64 + d.jitter;
      const z = wLz - 0.16 + p * 0.64 - d.jitter;
      const y = 1.18 - p * p * 1.36;
      d.mesh.position.set(x, y, z);
      const sc = 0.75 + Math.sin(p * Math.PI) * 0.45;
      d.mesh.scale.set(1.2 * sc, 0.75 * sc, 1.8 * sc);
    }
    for (const r of ripples) {
      const p = (elapsed * 0.65 + r.phase) % 1;
      r.mesh.scale.setScalar(0.6 + p * 1.5);
      r.mesh.position.y = -0.18 + (1 - p) * 0.015;
    }
  }
  move(0);

  return {
    scene: fScene,
    all,
    move,
    dispose() {
      all.traverse((o) => o.geometry?.dispose());
      ownMats.forEach((m) => m.dispose());
      ownMats.clear();
    },
  };
}

  let middle = [0, 0], moved = false;
  function show(house, devices) {
    const plan = JSON.stringify(house), who = layoutKey(house, devices);
    if (who === shown) {
      for (const one of tags) write(Object.assign(one, { device: devices.find((d) => d.mac === one.device.mac) || one.device }));
      return;
    }
    if (plan !== shape) middle = build(house);
    shape = plan;
    shown = who;
    drop(people);
    labels.replaceChildren();
    tags = [];
    const parts = [], spotsTaken = [];
    for (const place of house.rooms) {
      const here = devices.filter((v) => v.room === place.id);
      spots(place, here).forEach(([px, py], i) => {
        spotsTaken.push([px, py]);
        const v = here[i], at = [px - middle[0], 0, py - middle[1]];
        parts.push(placed(deviceModel(v), at[0], at[2], v.turn));
        tag(at[0], LABEL[v.kind || v.group] || 4.6, at[2], v);
      });
    }
    people = parts.length ? join(group(parts)) : null;
    if (people) scene.add(people);
    if (house.pet) {
      if (!pet) {
        pet = createPet(look);
        pet.scene.environment = scene.environment;
        pet.scene.environmentIntensity = 0.35;
        const warm = new THREE.DirectionalLight("#fff0da", SUN * 0.8);
        warm.position.set(-0.4, 0.8, 0.45);
        pet.scene.add(warm, new THREE.HemisphereLight("#ffffff", "#b59f88", SKY * 0.62));
      }
      petCalled = house.pet;
      const places = JSON.stringify(spotsTaken);
      if (stood !== plan + places) pet.setMap(house.rooms, [...walls, ...spotsTaken.map(([x, y]) => [x - 0.5, y - 0.5, x + 0.5, y + 0.5])]);
      stood = plan + places;
      pet.all.position.set(-middle[0], 0, -middle[1]);
      if (!moved) { pet.move(0); moved = true; }
      labels.append(petName);
      ensureMotion();
    }
    if (house.pond) {
      if (fish) fish.dispose();
      fish = createPondFish(house.pond, look);
      fish.all.position.set(house.pond.at[0] - middle[0], 0, house.pond.at[1] - middle[1]);
      ensureMotion();
    } else if (fish) {
      fish.dispose();
      fish = null;
      if (!pet || !petAwake) stopMotion();
    }
    redraw();
  }

  let grip = null;
  const canvas = renderer.domElement;
  canvas.addEventListener("pointerdown", (e) => { grip = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener("pointermove", (e) => {
    if (!grip) return;
    if (snapImg.style.display !== "none") snapImg.style.display = "none";
    turn -= (e.clientX - grip[0]) * 0.008;
    tilt = Math.min(1.5, Math.max(0.45, tilt + (e.clientY - grip[1]) * 0.006));
    grip = [e.clientX, e.clientY];
    redraw();
  });
  for (const type of ["pointerup", "pointercancel"]) canvas.addEventListener(type, () => { grip = null; });
  canvas.addEventListener("webglcontextlost", (e) => e.preventDefault()); // required so iPadOS can restore the context
  canvas.addEventListener("webglcontextrestored", () => { sky.shadow.needsUpdate = true; redraw(); }); // iPadOS may drop it while in the background
  const watch = new ResizeObserver(redraw);
  watch.observe(host);

  return {
    show,
    setAnimated,
    dispose() {
      cancelAnimationFrame(frame);
      clearTimeout(pause);
      stopMotion();
      if (pet) pet.dispose();
      if (fish) fish.dispose();
      watch.disconnect();
      drop(home);
      drop(people);
      dropSurfaces();
      drop(ground);
      ground.material.dispose();
      fade.dispose();
      room.dispose();
      one.depthTexture.dispose();
      for (const target of [quick, one, sum]) target.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      host.replaceChildren();
    },
  };
}

export { createHouse, layoutKey, labelOf, wallPieces, spots };
