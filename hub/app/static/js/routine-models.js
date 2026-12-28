/* Toy-like 3D models for the routine chart, one per kind of step.
   Each maker returns { group, tick(p) }: p runs 0..1 through one short show, and 0 and 1 are the same resting pose. */
import * as THREE from "../vendor/three-0.184.0/three.module.min.js";

const { PI, sin, cos, abs, max, min } = Math;
const TAU = PI * 2;
const WHITE = "#ffffff";

const swell = (p) => sin(PI * p); // 0 at rest, 1 mid-show
const part = (p, from, to) => min(1, max(0, (p - from) / (to - from))); // progress through one stretch of the show
const ease = (x) => x * x * (3 - 2 * x);

function mesh(geometry, color, { pos = [0, 0, 0], rot = [0, 0, 0], scale = 1, rough = 0.42, glaze = false, ...rest } = {}) {
  const look = { color, roughness: rough, ...rest };
  const m = new THREE.Mesh(geometry, glaze // a clear shiny coat, for china, enamel and rubber
    ? new THREE.MeshPhysicalMaterial({ ...look, clearcoat: 1, clearcoatRoughness: 0.12 }) : new THREE.MeshStandardMaterial(look));
  m.castShadow = m.receiveShadow = !rest.transparent;
  m.position.set(...pos);
  m.rotation.set(...rot);
  m.scale.set(...(Array.isArray(scale) ? scale : [scale, scale, scale]));
  return m;
}

function group(children, { pos = [0, 0, 0], rot = [0, 0, 0], scale = 1 } = {}) {
  const g = new THREE.Group();
  g.add(...children);
  g.position.set(...pos);
  g.rotation.set(...rot);
  g.scale.setScalar(scale);
  return g;
}

const ball = (r, color, o) => mesh(new THREE.SphereGeometry(r, ...(r < 0.12 ? [14, 10] : r < 0.3 ? [22, 16] : [36, 26])), color, o);
const pill = (r, len, color, o) => mesh(new THREE.CapsuleGeometry(r, len, 8, 20), color, o);
const tube = (r, len, color, o) => mesh(new THREE.CylinderGeometry(r, r, len, 28), color, o);
const ring = (r, thick, color, o) => mesh(new THREE.TorusGeometry(r, thick, 14, 40), color, o);
const arc = (r, thick, angle, color, o) => mesh(new THREE.TorusGeometry(r, thick, 10, 24, angle), color, o);
const lathe = (points, color, o) =>
  mesh(new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), 48), color, { side: THREE.DoubleSide, ...o });

/** A flat outline given soft edges and thickness, centred front to back. */
function puffy(shape, depth, color, o = {}, bevel = 0.06) {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 5, curveSegments: 20,
  });
  g.translate(0, 0, -depth / 2);
  return mesh(g, color, o);
}

function box(w, h, d, color, o, r = 0.1) {
  const x = w / 2 - r, y = h / 2 - r;
  const s = new THREE.Shape([[-x, -y], [x, -y], [x, y], [-x, y]].map((q) => new THREE.Vector2(...q)));
  return puffy(s, d - 2 * r, color, o, r);
}

function outline(points, close = true) {
  const s = new THREE.Shape();
  s.moveTo(...points[0]);
  points.slice(1).forEach((q) => (q.length === 4 ? s.quadraticCurveTo(...q) : s.lineTo(...q)));
  if (close) s.closePath();
  return s;
}

const curve = (points) => new THREE.CatmullRomCurve3(points.map((q) => new THREE.Vector3(...q)));

/** A cord, seam or trim that follows a smooth path. */
const cord = (points, r, color, o, closed = false) => {
  const path = curve(points);
  path.closed = closed;
  return mesh(new THREE.TubeGeometry(path, points.length * 10, r, 10, closed), color, { rough: 0.6, ...o });
};

/** A row of sewing stitches along a path, drawn in one go. */
function stitches(points, count, color = WHITE) {
  const path = curve(points), at = new THREE.Object3D();
  const row = new THREE.InstancedMesh(
    new THREE.CapsuleGeometry(0.011, 0.045, 3, 6).rotateX(PI / 2), new THREE.MeshStandardMaterial({ color, roughness: 0.7 }), count);
  for (let i = 0; i < count; i++) {
    const u = (i + 0.5) / count, spot = path.getPointAt(u);
    at.position.copy(spot);
    at.lookAt(spot.add(path.getTangentAt(u)));
    at.updateMatrix();
    row.setMatrixAt(i, at.matrix);
  }
  return row;
}

const GOLD = { rough: 0.22, metalness: 0.75 };
const gold = "#f7c04a";

/** A tied bow, facing forward. */
function bow(size, color, o = {}) {
  return group([
    ...[-1, 1].map((s) => cord([[0, 0, 0], [s * 0.2, 0.14, 0.02], [s * 0.34, 0.03, 0.03], [s * 0.2, -0.09, 0.02], [0, 0, 0]], 0.045, color)),
    ...[-1, 1].map((s) => cord([[0, 0, 0], [s * 0.1, -0.12, 0.03], [s * 0.17, -0.27, 0.02]], 0.035, color)), ball(0.075, color, { pos: [0, 0, 0.03] }),
  ], { ...o, scale: size });
}

function star(r, color, o = {}) {
  const pts = [...Array(10)].map((_, i) => {
    const a = PI / 2 + (i * PI) / 5, d = i % 2 ? r * 0.5 : r;
    return [cos(a) * d, sin(a) * d];
  });
  return puffy(outline(pts), r * 0.2, color, { emissive: color, emissiveIntensity: 0.25, ...o }, r * 0.14);
}

/** Happy eyes, rosy cheeks and a smile, on the front of something at depth z. */
function face(z, size = 1, dark = "#3b2a4a") {
  return group([
    ball(0.075, dark, { pos: [-0.24, 0.06, 0], rough: 0.2 }), ball(0.075, dark, { pos: [0.24, 0.06, 0], rough: 0.2 }),
    ball(0.025, WHITE, { pos: [-0.215, 0.09, 0.065] }), ball(0.025, WHITE, { pos: [0.265, 0.09, 0.065] }),
    arc(0.13, 0.028, PI, dark, { pos: [0, -0.03, 0.02], rot: [0, 0, PI] }),
    ball(0.075, "#ff9db5", { pos: [-0.4, -0.08, -0.04], scale: [1, 0.7, 0.4] }),
    ball(0.075, "#ff9db5", { pos: [0.4, -0.08, -0.04], scale: [1, 0.7, 0.4] }),
  ], { pos: [0, 0, z], scale: size });
}

/** Bubbles that swell, drift up and pop during the show; none at rest. */
function bubbles(spots, rise = 1.1) {
  const all = spots.map(([x, y, z, r]) =>
    ball(r, "#d8f3ff", { pos: [x, y, z], rough: 0.08, transparent: true, opacity: 0.7, emissive: "#a5e3ff", emissiveIntensity: 0.75 }));
  return {
    group: group(all),
    tick(p) {
      all.forEach((b, i) => {
        const from = (i / all.length) * 0.5, q = part(p, from, from + 0.5);
        b.visible = q > 0 && q < 1;
        b.scale.setScalar(max(0.001, min(1, q * 5) * (q > 0.92 ? 1.25 : 1)));
        b.position.set(spots[i][0] + sin(q * 7 + i) * 0.1, spots[i][1] + q * rise, spots[i][2]);
      });
    },
  };
}

function potty() {
  const china = "#fdfdff", seatColor = "#ff8fc0";
  const lid = group([
    mesh(new THREE.CylinderGeometry(0.58, 0.58, 0.09, 40), seatColor, { pos: [0, 0.04, 0.56], scale: [1, 1, 1.12] }),
    star(0.22, "#ffe066", { pos: [0, -0.02, 0.6], rot: [PI / 2, 0, 0] }),
  ], { pos: [0, 0.12, -0.5] });
  const swirl = group([0, 1, 2].map((i) =>
    arc(0.12 + i * 0.09, 0.028, 4, WHITE, { rot: [PI / 2, 0, i * 2] })), { pos: [0, 0.03, 0.08] });
  const handle = group([pill(0.05, 0.16, gold, { pos: [0.1, 0, 0], rot: [0, 0, PI / 2], ...GOLD }), ball(0.07, gold, GOLD)], { pos: [0.42, 0.9, -0.62] });
  const body = group([
    lathe([[0, -1], [0.44, -1], [0.47, -0.96], [0.46, -0.9], [0.34, -0.72], [0.3, -0.6], [0.36, -0.4], [0.52, -0.22], [0.6, -0.1], [0.63, 0], [0.62, 0.06], [0.5, 0.06], [0.42, -0.08], [0, -0.1]], china, { scale: [1, 1, 1.12], pos: [0, 0, 0.06], glaze: true, rough: 0.2 }),
    ring(0.455, 0.03, seatColor, { pos: [0, -0.9, 0.06], rot: [PI / 2, 0, 0], scale: [1, 1.12, 1] }), box(0.62, 0.5, 0.5, china, { pos: [0, -0.25, -0.62], glaze: true, rough: 0.2 }, 0.12),
    ...[-0.24, 0.24].map((x) => pill(0.06, 0.12, gold, { pos: [x, 0.12, -0.52], rot: [0, 0, PI / 2], ...GOLD })),
    stitches([[-0.44, 0.24, -0.655], [0, 0.24, -0.655], [0.44, 0.24, -0.655]], 13, seatColor),
    ring(0.53, 0.09, seatColor, { pos: [0, 0.09, 0.08], rot: [PI / 2, 0, 0], scale: [1, 1.12, 0.8] }),
    mesh(new THREE.CircleGeometry(0.46, 32), "#56c7f5", { pos: [0, 0, 0.08], rot: [-PI / 2, 0, 0], rough: 0.1 }),
    box(1.12, 0.86, 0.38, china, { pos: [0, 0.6, -0.86], glaze: true, rough: 0.2 }), box(1.24, 0.15, 0.48, seatColor, { pos: [0, 1.08, -0.86] }, 0.07),
    swirl, handle, lid,
  ], { rot: [0, -0.42, 0], scale: 0.94 });
  const roll = group([
    lathe([[0.1, -0.16], [0.24, -0.16], [0.25, -0.14], [0.25, 0.14], [0.24, 0.16], [0.1, 0.16], [0.1, -0.16]], WHITE, { rough: 0.95 }), ring(0.1, 0.018, "#c9a27a", { pos: [0, 0.16, 0], rot: [PI / 2, 0, 0] }),
    ring(0.16, 0.006, "#d9d5e6", { pos: [0, 0.163, 0], rot: [PI / 2, 0, 0] }), ring(0.21, 0.006, "#d9d5e6", { pos: [0, 0.163, 0], rot: [PI / 2, 0, 0] }), box(0.02, 0.32, 0.2, WHITE, { pos: [0.25, 0, 0.1], rough: 0.95 }, 0.008),
  ], { pos: [0.86, -0.84, 0.3], rot: [0, -0.5, 0] });
  const splash = bubbles([[-0.2, 0.2, 0.5, 0.09], [0.15, 0.2, 0.6, 0.12], [0, 0.25, 0.4, 0.07], [0.3, 0.2, 0.4, 0.08]], 1);
  return {
    group: group([body, roll, splash.group], { pos: [-0.1, 0, 0] }),
    tick(p) {
      lid.rotation.x = -1.6 + 1.5 * swell(part(p, 0, 0.36));
      handle.rotation.z = -0.8 * swell(part(p, 0.36, 0.52));
      swirl.rotation.y = -TAU * 3 * ease(part(p, 0.42, 1));
      body.position.y = -0.06 + 0.08 * abs(sin(part(p, 0.4, 0.8) * TAU));
      splash.tick(part(p, 0.45, 1));
    },
  };
}

function teeth() {
  const tooth = group([
    ball(0.72, "#fffdf6", { pos: [0, 0.16, 0], scale: [1.08, 0.92, 0.8], rough: 0.18, glaze: true }),
    ball(0.42, "#fffdf6", { pos: [-0.36, 0.5, 0], scale: [1, 0.8, 1], rough: 0.18, glaze: true }), ball(0.42, "#fffdf6", { pos: [0.36, 0.5, 0], scale: [1, 0.8, 1], rough: 0.18, glaze: true }),
    pill(0.26, 0.5, "#fffdf6", { pos: [-0.36, -0.5, 0], rot: [0, 0, -0.14], rough: 0.18, glaze: true }),
    pill(0.26, 0.5, "#fffdf6", { pos: [0.36, -0.5, 0], rot: [0, 0, 0.14], rough: 0.18, glaze: true }),
    face(0.56, 1.05), bow(0.62, "#ff6fae", { pos: [-0.45, 0.82, 0.3], rot: [-0.3, -0.2, 0.25] }),
  ], { pos: [-0.4, 0, 0] });
  const bristles = [...Array(12)].map((_, i) =>
    tube(0.055, 0.26, i % 3 === 1 ? "#7dd3fc" : WHITE, { pos: [-0.3 + (i % 6) * 0.12, -0.18, i < 6 ? -0.06 : 0.07] }));
  const brush = group([
    pill(0.12, 0.7, "#ff6fae", { pos: [0.8, 0, 0], rot: [0, 0, PI / 2], glaze: true }),
    ...[0.62, 0.74, 0.86, 0.98].map((x) => ring(0.118, 0.02, WHITE, { pos: [x, 0, 0], rot: [0, PI / 2, 0] })), box(0.76, 0.08, 0.26, WHITE, { pos: [0, -0.08, 0] }, 0.035),
    pill(0.13, 0.62, "#ff6fae", { rot: [0, 0, PI / 2] }),
    ...bristles,
    group([ball(0.12, "#a7f3d0", { pos: [-0.16, 0, 0] }), ball(0.14, WHITE, { pos: [0, 0.02, 0] }), ball(0.12, "#a7f3d0", { pos: [0.16, 0, 0] })], { pos: [0, -0.33, 0] }),
  ]);
  const foam = bubbles([[-0.7, 0.4, 0.8, 0.13], [-0.2, 0.5, 0.85, 0.16], [0.15, 0.3, 0.85, 0.11], [-0.45, 0.6, 0.8, 0.1], [0, 0.6, 0.85, 0.12]], 0.75);
  return {
    group: group([tooth, brush, foam.group], { pos: [-0.05, 0, 0] }),
    tick(p) {
      const near = ease(min(1, swell(p) * 1.8));
      const scrub = sin(p * TAU * 6) * near;
      brush.position.set(0.62 - 0.72 * near + scrub * 0.28, 0.72 + 0.05 * near, 0.35 + 0.6 * near);
      brush.rotation.set(-0.9 * near, 0.15, -0.55 + 0.45 * near);
      tooth.rotation.z = scrub * 0.07;
      foam.tick(p);
    },
  };
}

function washFace() {
  const skin = "#e8b088", hair = "#4a2c23", cloth = "#58c4f6";
  const head = group([
    ball(0.8, skin, { rough: 0.6 }), ball(0.16, skin, { pos: [-0.8, -0.05, 0] }), ball(0.16, skin, { pos: [0.8, -0.05, 0] }),
    mesh(new THREE.SphereGeometry(0.86, 36, 20, 0, TAU, 0, PI * 0.5), hair, { rot: [-0.5, 0, 0], rough: 0.7 }),
    ball(0.27, hair, { pos: [-0.66, 0.66, -0.1], rough: 0.7 }), ball(0.27, hair, { pos: [0.66, 0.66, -0.1], rough: 0.7 }),
    ring(0.15, 0.055, "#ff6fae", { pos: [-0.55, 0.54, -0.02], rot: [0.4, 0.9, 0] }), ring(0.15, 0.055, "#ff6fae", { pos: [0.55, 0.54, -0.02], rot: [0.4, -0.9, 0] }),
    ball(0.07, "#d99a72", { pos: [0, -0.06, 0.8] }), face(0.75, 1.15),
    ball(0.09, "#d98d78", { pos: [-0.86, -0.05, 0.08], scale: [0.6, 1, 0.6] }), ball(0.09, "#d98d78", { pos: [0.86, -0.05, 0.08], scale: [0.6, 1, 0.6] }),
    ...[-1, 1].flatMap((s) => [
      cord([[s * 0.17, 0.25, 0.77], [s * 0.28, 0.29, 0.74], [s * 0.39, 0.25, 0.71]], 0.022, hair), // eyebrow
      ...[0, 1].map((i) => cord([[s * (0.33 + i * 0.03), 0.11 - i * 0.04, 0.74], [s * (0.39 + i * 0.03), 0.15 - i * 0.05, 0.73]], 0.013, "#3b2a4a")), // lashes
      ...[0, 1, 2].map((i) => cord([[s * 0.03, 0.83, 0.05], [s * (0.2 + i * 0.14), 0.7 - i * 0.05, 0.42 - i * 0.05], [s * (0.27 + i * 0.2), 0.45 - i * 0.05, 0.68 - i * 0.12]], 0.05, i % 2 ? "#5b382c" : hair, { rough: 0.55 })), // combed hair
      cord([[s * 0.5, 0.82, -0.05], [s * 0.7, 0.88, 0.05], [s * 0.86, 0.7, 0.02]], 0.035, "#6b4536"),
    ]),
    ring(0.5, 0.16, WHITE, { pos: [0, -0.8, 0], rot: [PI / 2, 0, 0], rough: 1 }), ring(0.57, 0.12, "#ffd1e6", { pos: [0, -0.92, 0], rot: [PI / 2, 0, 0], rough: 1 }), // a towel round the neck
  ], { pos: [-0.15, -0.02, 0], scale: 0.94 });
  const towel = group([
    box(0.62, 0.56, 0.16, cloth, { rough: 0.9 }, 0.075), box(0.64, 0.09, 0.18, WHITE, { pos: [0, -0.15, 0], rough: 0.9 }, 0.04), box(0.64, 0.04, 0.18, WHITE, { pos: [0, -0.05, 0], rough: 0.9 }, 0.018),
    stitches([[-0.26, 0.23, 0.085], [0, 0.23, 0.085], [0.26, 0.23, 0.085]], 9), star(0.1, "#ffe066", { pos: [0.12, 0.09, 0.085] }),
  ]);
  const suds = bubbles([[-0.75, -0.2, 0.75, 0.15], [-0.3, 0.1, 0.95, 0.11], [0.35, 0, 0.95, 0.16], [0.1, -0.3, 1, 0.12], [-0.55, 0.3, 0.8, 0.1], [0.7, 0.2, 0.7, 0.12]], 0.85);
  return {
    group: group([head, towel, suds.group]),
    tick(p) {
      const near = ease(min(1, swell(p) * 1.8)), a = p * TAU * 3;
      towel.position.set(1.12 + near * (-1.05 + cos(a) * 0.5), -0.42 + near * (0.2 + sin(a) * 0.32), 0.3 + near * 0.72);
      towel.rotation.set(-0.15, -0.35 * (1 - near), 0.2 + near * sin(a) * 0.35);
      head.rotation.z = near * sin(a) * 0.1;
      suds.tick(p);
    },
  };
}

function dress() {
  const pink = "#ff6fae", light = "#ffd1e6";
  const skirt = lathe([[0.27, 0.12], [0.36, 0], [0.56, -0.32], [0.82, -0.7], [0.94, -0.86], [0.9, -0.9], [0.5, -0.4], [0.2, 0.1]], pink, { rough: 0.6 });
  const fold = (a, y) => 1 + 0.1 * cos(a * 9) * max(0, 0.12 - y); // gathers the cloth, deepest at the hem
  const hem = (r, y, lift) => [...Array(72)].map((_, i) => { const a = (i / 72) * TAU, d = r * fold(a, y) + lift; return [cos(a) * d, y, sin(a) * d]; });
  const v = skirt.geometry.attributes.position;
  for (let i = 0; i < v.count; i++) {
    const x = v.getX(i), y = v.getY(i), z = v.getZ(i);
    const k = fold(Math.atan2(z, x), y);
    v.setX(i, x * k); v.setZ(i, z * k);
  }
  skirt.geometry.computeVertexNormals();
  const dots = [...Array(8)].map((_, i) => {
    const a = (i / 8) * TAU + 0.2;
    return star(0.1, "#ffe066", { pos: [cos(a) * 0.74, -0.52, sin(a) * 0.74], rot: [-0.55, PI / 2 - a, 0, "YXZ"] });
  });
  const gown = group([
    skirt, ...dots, cord(hem(0.92, -0.86, 0.01), 0.035, gold, GOLD, true), cord(hem(0.67, -0.48, 0.015), 0.016, WHITE, {}, true),
    lathe([[0.3, -0.4], [0.7, -0.8], [0.86, -0.95], [0.82, -0.96], [0.3, -0.5]], WHITE, { rough: 0.9 }), // petticoat
    ...[...Array(11)].map((_, i) => ball(0.032, "#fff8ef", { pos: [sin((i - 5) * 0.27) * 0.25, 0.7 - 0.09 * cos((i - 5) * 0.3), 0.05 + cos((i - 5) * 0.27) * 0.19], rough: 0.15 })), // pearls
    ...[-1, 1].map((s) => ring(0.13, 0.03, gold, { pos: [s * 0.47, 0.47, 0], rot: [PI / 2, s * 0.35, 0], ...GOLD })),
    cord([[-0.27, 0.6, 0.17], [-0.2, 0.35, 0.21], [-0.14, 0.15, 0.22]], 0.016, light), cord([[0.27, 0.6, 0.17], [0.2, 0.35, 0.21], [0.14, 0.15, 0.22]], 0.016, light),
    lathe([[0.27, 0.1], [0.32, 0.3], [0.38, 0.55], [0.3, 0.72], [0.2, 0.74]], pink, { rough: 0.6, scale: [1, 1, 0.72] }),
    ball(0.21, light, { pos: [-0.42, 0.62, 0] }), ball(0.21, light, { pos: [0.42, 0.62, 0] }),
    ring(0.27, 0.055, "#ffe066", { pos: [0, 0.1, 0], rot: [PI / 2, 0, 0] }), ring(0.21, 0.05, light, { pos: [0, 0.74, 0], rot: [PI / 2, 0, 0], scale: [1, 0.75, 1] }),
    bow(0.85, "#ffe066", { pos: [0, 0.12, 0.31] }), ball(0.05, "#ff4f93", { pos: [0, 0.12, 0.38], rough: 0.1 }),
    ball(0.045, WHITE, { pos: [0, 0.35, 0.25] }), ball(0.045, WHITE, { pos: [0, 0.52, 0.28] }),
  ], { scale: 1.12, pos: [0, 0.08, 0] });
  const sparkles = [...Array(5)].map((_, i) => star(0.13, "#fff3b0", { pos: [cos(i * 1.26) * 1.25, sin(i * 2.4) * 0.6, 0.2] }));
  return {
    group: group([gown, ...sparkles]),
    tick(p) {
      gown.rotation.y = TAU * 2 * ease(p);
      gown.scale.set(1.12 + 0.16 * swell(p), 1.12 - 0.05 * swell(p), 1.12 + 0.16 * swell(p));
      gown.position.y = 0.08 + 0.12 * swell(p);
      sparkles.forEach((s, i) => { s.scale.setScalar(max(0.001, abs(sin(p * TAU * 1.5 + i)) * swell(p))); s.rotation.z = p * 4; });
    },
  };
}

function breakfast() {
  const colors = ["#ffb703", "#ff7eb6", "#7ddf9a", "#ff9f5a", "#8ecbff"];
  const loop = (i) => ring(0.115, 0.055, colors[i % 5], { rough: 0.75 });
  const cereal = [...Array(15)].map((_, i) => {
    const r = loop(i), a = i * 2.4, d = 0.17 * Math.sqrt(i) + 0.05;
    r.position.set(cos(a) * d, 0.27 + (i % 3) * 0.03, sin(a) * d);
    r.rotation.set(PI / 2 + sin(i) * 0.4, cos(i) * 0.4, 0);
    return r;
  });
  const bite = loop(1);
  bite.position.set(0, 0.09, 0);
  bite.rotation.x = 1.3;
  const spoon = group([
    ball(0.23, "#e4e9f5", { scale: [0.85, 0.3, 1.1], rough: 0.15, metalness: 0.85 }), pill(0.05, 0.85, "#ff6fae", { pos: [0, 0.14, -0.72], rot: [PI / 2 + 0.2, 0, 0] }), bite,
  ]);
  const saucer = group([
    lathe([[0, -0.78], [0.7, -0.78], [1.12, -0.66], [1.16, -0.68], [0.72, -0.84], [0, -0.84]], "#fff3dc", { glaze: true, rough: 0.25 }), ring(1.13, 0.03, "#ff8fc0", { pos: [0, -0.66, 0], rot: [PI / 2, 0, 0] }),
  ]);
  const bowl = group([
    lathe([[0, -0.7], [0.42, -0.7], [0.44, -0.58], [0.76, -0.28], [0.98, 0.24], [1, 0.32], [0.92, 0.32], [0.7, -0.2], [0, -0.45]], "#3aa9ea", { rough: 0.25, glaze: true }),
    ring(0.96, 0.045, WHITE, { pos: [0, 0.32, 0], rot: [PI / 2, 0, 0], glaze: true }), ring(0.45, 0.04, WHITE, { pos: [0, -0.66, 0], rot: [PI / 2, 0, 0], glaze: true }),
    mesh(new THREE.CylinderGeometry(0.91, 0.86, 0.1, 48), "#fffaf0", { pos: [0, 0.18, 0], rough: 0.2 }),
    ...[[-0.5, 0.42], [-0.62, 0.2], [0.1, 0.66]].map(([x, z]) => ball(0.1, "#4c5fc4", { pos: [x, 0.28, z], rough: 0.5 })), // blueberries
    ...[[-0.12, -0.5, 0.4], [0.36, 0.5, -0.5]].map(([x, z, r]) => group([ // strawberries
      mesh(new THREE.SphereGeometry(0.17, 20, 16), "#f0384f", { scale: [0.9, 1.1, 0.9], glaze: true }), mesh(new THREE.ConeGeometry(0.13, 0.08, 6), "#4caf50", { pos: [0, 0.18, 0] }),
      ...[0, 1, 2, 3, 4, 5].map((i) => ball(0.014, "#ffe9a8", { pos: [cos(i * 1.05) * 0.15, (i % 2) * 0.09 - 0.03, sin(i * 1.05) * 0.15] })),
    ], { pos: [x, 0.34, z], rot: [r, 0, r] })),
    ...cereal, ...[-0.9, 0, 0.9].map((a) => star(0.15, "#ffe066", { pos: [sin(a) * 0.86, -0.1, cos(a) * 0.86], rot: [0.42, a, 0] })),
  ]);
  return {
    group: group([saucer, bowl, spoon]),
    tick(p) {
      const up = ease(swell(part(p, 0.25, 1))), dip = swell(part(p, 0, 0.3));
      spoon.position.set(0.5 - 0.2 * up, 0.44 - 0.2 * dip + 0.72 * up, 0.12 + 0.35 * up);
      spoon.rotation.set(0.1 - 0.15 * up, -2.4, 0.1 * sin(p * TAU * 2));
      bite.visible = p > 0.2 && p < 0.9;
      cereal.forEach((c, i) => { c.position.y = 0.27 + (i % 3) * 0.03 + 0.05 * sin(p * TAU * 3 + i) * swell(p); });
      bowl.rotation.y = 0.12 * sin(p * TAU);
    },
  };
}

function shoes() {
  const upper = outline([[-0.62, -0.28], [-0.66, 0.36], [-0.56, 0.42, -0.42, 0.36], [-0.3, 0.2, -0.12, 0.28], [0.12, 0.05, 0.34, 0], [0.72, -0.04, 0.72, -0.28]]);
  const sole = outline([[-0.68, -0.44], [-0.72, -0.28], [0.76, -0.28], [0.82, -0.44, 0.66, -0.46]]);
  const shoe = (color, x, z) => {
    const s = group([
      puffy(upper, 0.36, color, { rough: 0.6 }, 0.09), puffy(sole, 0.42, WHITE, { rough: 0.7 }, 0.07),
      ball(0.22, WHITE, { pos: [0.62, -0.2, 0], scale: [0.9, 0.75, 1.15], rough: 0.7 }),
      ...[0, 1, 2].flatMap((i) => { // criss-cross laces down the front
        const x = -0.1 + i * 0.13, y = 0.4 - i * 0.085, x2 = x + 0.12, y2 = y - 0.08;
        return [-1, 1].flatMap((s) => [
          cord([[x, y - 0.07, s * 0.2], [(x + x2) / 2, (y + y2) / 2 + 0.015, 0], [x2, y2 - 0.07, -s * 0.2]], 0.026, WHITE), ring(0.032, 0.012, gold, { pos: [x, y - 0.06, s * 0.215], rot: [PI / 2 - s * 0.7, 0, 0], ...GOLD }),
        ]);
      }),
      bow(0.62, WHITE, { pos: [-0.12, 0.44, 0], rot: [-0.9, PI / 2, 0, "YXZ"] }), puffy(outline([[-0.06, 0.1], [-0.25, 0.46], [-0.2, 0.53, -0.12, 0.48], [0.04, 0.26]]), 0.2, "#ff9dbb", { rough: 0.7 }, 0.04), // tongue
      ...[-1, 1].flatMap((s) => [
        stitches([[-0.58, 0.12, s * 0.275], [-0.35, 0.09, s * 0.275], [-0.12, 0.17, s * 0.275], [0.12, 0, s * 0.275], [0.34, -0.1, s * 0.275]], 18), stitches([[0.36, -0.26, s * 0.275], [0.38, -0.14, s * 0.275], [0.46, -0.06, s * 0.25]], 5),
        cord([[-0.7, -0.36, s * 0.285], [0, -0.37, s * 0.285], [0.7, -0.38, s * 0.28]], 0.022, "#ff5c8a"),
      ]),
      ...[...Array(9)].flatMap((_, i) => [-1, 1].map((s) => box(0.07, 0.05, 0.04, "#e3deee", { pos: [-0.62 + i * 0.16, -0.48, s * 0.25] }, 0.015))), // tread
      box(0.05, 0.3, 0.16, "#ffe066", { pos: [-0.75, 0.12, 0], rot: [0, 0, -0.06] }, 0.02),
      star(0.16, "#ffe066", { pos: [-0.3, -0.04, 0.29] }), star(0.16, "#ffe066", { pos: [-0.3, -0.04, -0.29], rot: [0, PI, 0] }),
      ring(0.2, 0.055, WHITE, { pos: [-0.46, 0.42, 0], rot: [PI / 2, 0.12, 0], rough: 0.9 }),
    ]);
    s.userData = { x, z };
    return s;
  };
  const pair = [shoe("#ff5c8a", 0.12, 0.46), shoe("#ff5c8a", -0.12, -0.46)];
  return {
    group: group(pair, { rot: [0, -0.55, 0], scale: 1.08 }),
    tick(p) {
      pair.forEach((s, i) => { // hop, hop: one foot then the other
        const step = p * 3 + i * 0.5, hop = max(0, sin(step * TAU)) * min(1, swell(p) * 3);
        s.position.set(s.userData.x, hop * 0.55, s.userData.z);
        s.rotation.z = hop * 0.35;
      });
    },
  };
}

function toys() {
  const fur = "#c98a4b", tan = "#f3d3a4";
  const bear = group([
    ball(0.4, fur, { rough: 0.9 }), ball(0.16, fur, { pos: [-0.3, 0.32, 0], rough: 0.9 }), ball(0.16, fur, { pos: [0.3, 0.32, 0], rough: 0.9 }),
    ball(0.09, tan, { pos: [-0.3, 0.32, 0.11] }), ball(0.09, tan, { pos: [0.3, 0.32, 0.11] }),
    ball(0.19, tan, { pos: [0, -0.1, 0.31], scale: [1.1, 0.8, 0.7], rough: 0.9 }), ball(0.06, "#3b2a4a", { pos: [0, -0.03, 0.45] }),
    ball(0.055, "#3b2a4a", { pos: [-0.15, 0.09, 0.36] }), ball(0.055, "#3b2a4a", { pos: [0.15, 0.09, 0.36] }),
    ball(0.36, fur, { pos: [0, -0.55, 0], rough: 0.9 }), ball(0.24, tan, { pos: [0, -0.52, 0.17], rough: 0.95 }), bow(0.72, "#ff4f7b", { pos: [0, -0.32, 0.33] }),
    cord([[-0.07, -0.14, 0.45], [-0.03, -0.17, 0.46], [0, -0.12, 0.46], [0.03, -0.17, 0.46], [0.07, -0.14, 0.45]], 0.012, "#3b2a4a"), stitches([[0, 0.38, 0.12], [0, 0.26, 0.31], [0, 0.12, 0.385]], 6, "#8a5a2b"),
    ball(0.018, WHITE, { pos: [-0.135, 0.11, 0.41] }), ball(0.018, WHITE, { pos: [0.165, 0.11, 0.41] }),
    pill(0.11, 0.18, fur, { pos: [-0.4, -0.35, 0.2], rot: [0.6, 0, -0.9], rough: 0.9 }), pill(0.11, 0.18, fur, { pos: [0.4, -0.35, 0.2], rot: [0.6, 0, 0.9], rough: 0.9 }),
  ]);
  const beach = group([ball(0.27, "#ff4f7b", { glaze: true }), ring(0.255, 0.035, WHITE), ring(0.255, 0.035, "#ffe066", { rot: [0, PI / 2, 0] })]);
  const block = group([box(0.42, 0.42, 0.42, "#5fd38d", {}, 0.06), star(0.13, "#ffe066", { pos: [0, 0, 0.2] }), star(0.13, "#ff8fc0", { pos: [0.2, 0, 0], rot: [0, PI / 2, 0] }), star(0.13, "#7dd3fc", { pos: [0, 0.2, 0], rot: [-PI / 2, 0, 0] })]);
  const chest = "#8f7bf0";
  const crate = group([
    box(1.7, 0.85, 0.14, chest, { pos: [0, 0, 0.48] }, 0.06), box(1.7, 0.85, 0.14, chest, { pos: [0, 0, -0.48] }, 0.06),
    box(0.14, 0.85, 1, chest, { pos: [-0.8, 0, 0] }, 0.06), box(0.14, 0.85, 1, chest, { pos: [0.8, 0, 0] }, 0.06), box(1.6, 0.1, 1, "#6d5bd0", { pos: [0, -0.38, 0] }, 0.04),
    ...[-0.14, 0.14].map((y) => box(1.62, 0.018, 0.02, "#5a48b8", { pos: [0, y, 0.55] }, 0.008)), ...[-0.14, 0.14].map((y) => box(0.02, 0.018, 0.86, "#5a48b8", { pos: [-0.87, y, 0] }, 0.008)), // planks
    ...[-1, 1].flatMap((s) => [-1, 1].flatMap((t) => [box(0.2, 0.2, 0.05, gold, { pos: [s * 0.74, t * 0.32, 0.55], ...GOLD }, 0.022), ball(0.028, "#fff3c4", { pos: [s * 0.74, t * 0.32, 0.585], ...GOLD })])),
    star(0.26, "#ffe066", { pos: [0, 0, 0.57] }), ball(0.09, "#ff8fc0", { pos: [-0.55, 0, 0.56] }), ball(0.09, "#7dd3fc", { pos: [0.55, 0, 0.56] }),
  ], { pos: [0, -0.52, 0] });
  const things = [[bear, 0, 0.32, 0.06, 1], [beach, -0.56, 0.02, 0.12, 0], [block, 0.56, 0.02, 0.12, 2]];
  return {
    group: group([crate, ...things.map(([t]) => t)], { rot: [0, 0.32, 0], scale: 1.02 }),
    tick(p) {
      things.forEach(([t, x, y, z, turn]) => { // each toy leaps out and lands back in the box
        const q = part(p, turn * 0.2, turn * 0.2 + 0.5), up = swell(q);
        t.position.set(x, y + up * (turn === 1 ? 0.5 : 0.95), z);
        t.rotation.set(turn === 1 ? 0 : TAU * ease(q), 0, turn === 1 ? 0.25 * sin(q * TAU * 2) : 0.2);
      });
      crate.scale.y = 1 - 0.05 * abs(sin(p * TAU * 2)) * swell(p);
    },
  };
}

function bath() {
  const yellow = "#ffd23f";
  const duck = group([
    ball(0.34, yellow, { scale: [1.2, 0.8, 0.95], glaze: true }), ball(0.24, yellow, { pos: [0.24, 0.36, 0], glaze: true }),
    ball(0.13, "#ff8c42", { pos: [0.49, 0.32, 0], scale: [1, 0.45, 0.9] }), ball(0.17, yellow, { pos: [-0.38, 0.14, 0], scale: [1, 0.7, 0.7], rot: [0, 0, 0.6] }),
    ball(0.04, "#3b2a4a", { pos: [0.36, 0.43, 0.17] }), ball(0.04, "#3b2a4a", { pos: [0.36, 0.43, -0.17] }), ball(0.17, "#ffbf1f", { pos: [-0.06, 0.04, 0.29], scale: [1.2, 0.7, 0.4] }),
  ]);
  const foam = [...Array(16)].map((_, i) => {
    const a = (i / 16) * TAU;
    return ball(0.15 + (i % 3) * 0.045, WHITE, { pos: [cos(a) * 1.02, 0.12, sin(a) * 0.5], rough: 0.9 });
  });
  const tub = group([
    lathe([[0, -0.72], [0.5, -0.72], [0.74, -0.55], [0.86, 0], [0.92, 0.1], [0.84, 0.12], [0.76, 0], [0, -0.1]], "#fdfdff", { scale: [1.4, 1, 0.85], rough: 0.18, glaze: true }),
    ring(0.87, 0.07, "#ff8fc0", { pos: [0, 0.1, 0], rot: [PI / 2, 0, 0], scale: [1.4, 0.85, 1] }),
    mesh(new THREE.CircleGeometry(0.82, 48), "#6fd3fa", { pos: [0, 0.07, 0], rot: [-PI / 2, 0, 0], scale: [1.4, 0.85, 1], rough: 0.1 }),
    ...foam, ...[[-0.72, 0.35], [0.72, 0.35], [-0.72, -0.35], [0.72, -0.35]].map(([x, z]) => group([ball(0.14, gold, { scale: [1, 0.8, 1], ...GOLD }), cord([[0, 0, 0], [x * 0.08, 0.14, z * 0.1], [-x * 0.12, 0.26, 0]], 0.06, gold, GOLD)], { pos: [x, -0.76, z] })),
    cord([[-1.05, 0.1, -0.1], [-1.08, 0.55, -0.1], [-0.92, 0.72, -0.08], [-0.74, 0.66, -0.06], [-0.72, 0.52, -0.06]], 0.06, gold, GOLD), ring(0.07, 0.025, gold, { pos: [-0.72, 0.51, -0.06], rot: [PI / 2, 0, 0], ...GOLD }), // tap
    ...[-1, 1].map((s) => group([tube(0.04, 0.2, gold, { rot: [PI / 2, 0, 0], ...GOLD }), ball(0.075, s < 0 ? "#ff5c8a" : "#58c4f6", { pos: [0, 0, s * 0.12] })], { pos: [-1.08, 0.36, -0.1 + s * 0.12] })),
    group([ // towel over the side
      box(0.44, 0.52, 0.06, "#ff8fc0", { pos: [0, -0.24, 0.03], rough: 1 }, 0.025), box(0.44, 0.08, 0.26, "#ff8fc0", { pos: [0, 0.03, -0.08], rough: 1 }, 0.035),
      ...[-0.34, -0.41].map((y) => box(0.45, 0.03, 0.075, WHITE, { pos: [0, y, 0.03], rough: 1 }, 0.012)), stitches([[-0.17, -0.46, 0.065], [0, -0.46, 0.065], [0.17, -0.46, 0.065]], 6),
    ], { pos: [0.52, 0.14, 0.72], rot: [0.1, 0.18, 0] }),
  ]);
  const pops = bubbles([[-0.8, 0.3, 0.3, 0.13], [-0.4, 0.3, 0.45, 0.1], [0.75, 0.3, 0.35, 0.16], [0.4, 0.3, 0.45, 0.1], [-0.65, 0.4, 0, 0.12], [0.9, 0.4, 0, 0.09]], 0.95);
  return {
    group: group([tub, duck, pops.group], { rot: [0, -0.2, 0], pos: [0, -0.12, 0], scale: 0.95 }),
    tick(p) {
      const e = swell(p);
      duck.position.set(0.55 * sin(p * TAU) * e, 0.3 + 0.13 * abs(sin(p * TAU * 3)) * e, 0.05);
      duck.rotation.set(0, -0.35 + TAU * ease(p), 0.16 * sin(p * TAU * 3) * e);
      foam.forEach((f, i) => f.scale.setScalar(1 + 0.2 * sin(p * TAU * 2 + i) * e));
      pops.tick(p);
    },
  };
}

function pajamas() {
  const blue = "#7f9cff", trim = "#fff3b0";
  const shirt = outline([[-0.42, -0.5], [-0.42, 0.08], [-0.7, -0.2], [-0.92, 0.04], [-0.42, 0.56], [-0.18, 0.6], [0, 0.42, 0.18, 0.6], [0.42, 0.56], [0.92, 0.04], [0.7, -0.2], [0.42, 0.08], [0.42, -0.5]]);
  const legs = outline([[-0.4, 0.3], [-0.48, -0.85], [-0.08, -0.85], [0, -0.05], [0.08, -0.85], [0.48, -0.85], [0.4, 0.3]]);
  const specks = (list, z) => list.map(([x, y, r]) => star(r, trim, { pos: [x, y, z] }));
  const top = group([
    puffy(shirt, 0.16, blue, { rough: 0.8 }, 0.08), ...[-0.35, -0.12, 0.11].map((y) => group([tube(0.05, 0.03, WHITE, { rot: [PI / 2, 0, 0] }), ball(0.012, "#6784f0", { pos: [-0.016, 0, 0.018] }), ball(0.012, "#6784f0", { pos: [0.016, 0, 0.018] })], { pos: [0, y, 0.175] })),
    cord([[0, 0.42, 0.16], [0, 0, 0.165], [0, -0.52, 0.16]], 0.014, trim), ...[-1, 1].flatMap((s) => [
      puffy(outline([[0, 0.36], [s * 0.2, 0.62], [s * 0.34, 0.5], [s * 0.17, 0.32]]), 0.02, trim, { pos: [0, 0.01, 0.17], rough: 0.8 }, 0.02), // collar
      pill(0.06, 0.3, trim, { pos: [s * 0.83, -0.1, 0], rot: [0, 0, -s * 0.74], scale: [1, 1, 2.6], rough: 0.8 }), stitches([[s * 0.66, -0.06, 0.165], [s * 0.76, 0.06, 0.165], [s * 0.84, 0.13, 0.165]], 5),
    ]), stitches([[-0.4, -0.47, 0.165], [0, -0.47, 0.165], [0.4, -0.47, 0.165]], 13), puffy(outline([[0.15, 0.02], [0.38, 0.02], [0.38, -0.2], [0.265, -0.26], [0.15, -0.2]]), 0.01, "#93acff", { pos: [0, 0, 0.165], rough: 0.8 }, 0.015),
    ...specks([[-0.26, 0.18, 0.1], [0.265, -0.1, 0.08], [-0.25, -0.28, 0.12], [0.26, 0.36, 0.08]], 0.17),
  ], { pos: [0, 0.42, 0.08] });
  const pants = group([
    puffy(legs, 0.14, "#6784f0", { rough: 0.8 }, 0.08), box(0.92, 0.13, 0.34, trim, { pos: [0, 0.3, 0] }, 0.06), bow(0.5, WHITE, { pos: [0, 0.22, 0.2] }),
    ...[-0.28, 0.28].flatMap((x) => [pill(0.055, 0.34, trim, { pos: [x, -0.87, 0], rot: [0, 0, PI / 2], scale: [1, 1, 2.5], rough: 0.8 }), stitches([[x - 0.17, -0.77, 0.155], [x, -0.77, 0.155], [x + 0.17, -0.77, 0.155]], 5)]),
    ...specks([[-0.25, -0.1, 0.1], [0.27, -0.3, 0.11], [0.2, 0.08, 0.07], [-0.29, -0.55, 0.09], [0.28, -0.68, 0.08]], 0.16),
  ], { pos: [0, -0.48, 0] });
  const crescent = new THREE.Shape();
  crescent.absarc(0, 0, 0.42, 0.75, TAU - 0.75, false);
  crescent.absarc(0.24, 0, 0.3, TAU - 1.25, 1.25, true);
  const moon = group([puffy(crescent, 0.1, "#ffe066", { emissive: "#ffcf33", emissiveIntensity: 0.3 }, 0.05)], { pos: [1.22, 0.62, -0.1] });
  const twinkles = [[-1.3, 0.7, 0.15], [-1.15, -0.45, 0.11], [1.25, -0.4, 0.13]].map(([x, y, r]) => star(r, "#fff3b0", { pos: [x, y, -0.1] }));
  return {
    group: group([top, pants, moon, ...twinkles], { rot: [0, -0.16, 0], scale: 0.88, pos: [0, 0.1, 0] }),
    tick(p) {
      const e = swell(p), sway = sin(p * TAU * 2) * e;
      top.rotation.set(0, 0.5 * sway, 0.1 * sway);
      top.position.y = 0.42 + 0.14 * abs(sin(p * TAU * 2)) * e;
      pants.rotation.set(0, -0.4 * sway, -0.09 * sway);
      moon.rotation.z = -0.35 + 0.5 * sway;
      twinkles.forEach((s, i) => { s.scale.setScalar(1 + 0.5 * sin(p * TAU * 3 + i * 2) * e); s.rotation.z = p * TAU * 0.4; });
    },
  };
}

function story() {
  const page = (color) => { // one curved leaf, hinged at the spine
    const g = new THREE.PlaneGeometry(1.02, 1.24, 16, 1);
    const v = g.attributes.position;
    for (let i = 0; i < v.count; i++) { const x = v.getX(i) + 0.51; v.setX(i, x); v.setZ(i, 0.17 * sin(min(1, x / 1.02) * PI * 0.85)); }
    g.computeVertexNormals();
    return mesh(g, color, { side: THREE.DoubleSide, rough: 0.85 });
  };
  const right = group([page("#fffaf0")]), left = group([page("#fffaf0")], { rot: [0, PI, 0] });
  left.children[0].scale.z = -1;
  const turning = [0, 1].map(() => { const t = page("#fff1d6"); t.position.z = 0.13; return t; });
  const lines = [0, 1, 2].map((i) => pill(0.022, 0.46, "#b9a8d6", { pos: [0.52, 0.3 - i * 0.2, 0.2], rot: [0, 0, PI / 2] }));
  const book = group([
    box(1.14, 1.4, 0.09, "#e2557f", { pos: [-0.56, 0, -0.07] }, 0.04), box(1.14, 1.4, 0.09, "#e2557f", { pos: [0.56, 0, -0.07] }, 0.04), tube(0.075, 1.38, "#c23c66", { pos: [0, 0, -0.07] }),
    right, left, ...turning, ...lines,
    ...["#ff6f91", "#ffc14d", "#58c4f6"].map((c, i) => arc(0.33 - i * 0.075, 0.034, PI, c, { pos: [-0.52, 0, 0.18] })), // a rainbow and its clouds
    ...[-0.81, -0.7, -0.34, -0.23].map((x, i) => ball(0.085, "#dff1ff", { pos: [x, i % 3 ? 0.01 : -0.01, 0.19], scale: [1, 0.8, 0.6] })), star(0.12, "#ffbf1f", { pos: [-0.52, 0.44, 0.17] }), pill(0.022, 0.4, "#b9a8d6", { pos: [-0.52, -0.33, 0.2], rot: [0, 0, PI / 2] }),
    ...[-1, 1].flatMap((s) => [
      ...[0, 1, 2].map((i) => box(1.02, 1.22, 0.03, i % 2 ? "#efe3cc" : "#fffaf0", { pos: [s * (0.53 + i * 0.008), 0, -0.02 + i * 0.022], rough: 0.9 }, 0.012)), // stacked pages
      ...[-1, 1].map((t) => box(0.17, 0.17, 0.12, gold, { pos: [s * 1.07, t * 0.64, -0.07], ...GOLD }, 0.03)),
    ]),
    cord([[0.02, 0.62, 0.02], [0.03, 0, 0.05], [0.04, -0.62, 0.05], [0.1, -0.84, 0.03]], 0.028, "#8f7bf0"),
  ], { rot: [-0.85, 0, 0], pos: [0, -0.28, 0] });
  const magic = [["#ffe066", -0.5], ["#ff8fc0", 0], ["#7dd3fc", 0.5], ["#a7f3d0", -0.2], ["#ffe066", 0.3]].map(([c, x]) => { const s = star(0.17, c); s.userData.x = x; return s; });
  return {
    group: group([book, ...magic], { scale: 1.1 }),
    tick(p) {
      turning.forEach((t, i) => {
        const q = ease(part(p, 0.05 + i * 0.3, 0.55 + i * 0.3));
        t.visible = q > 0 && q < 1;
        t.rotation.y = -PI * q;
        t.scale.z = 1 - 2 * q || 0.001;
      });
      book.position.y = -0.28 + 0.07 * swell(p);
      magic.forEach((s, i) => {
        const q = part(p, 0.1 + i * 0.1, 0.55 + i * 0.1);
        s.visible = q > 0 && q < 1;
        s.position.set(s.userData.x * (0.6 + q), -0.1 + q * 1.15, 0.45);
        s.scale.setScalar(max(0.001, swell(q)));
        s.rotation.set(0, q * TAU, 0);
      });
    },
  };
}

/** By step id without its routine prefix: "m-teeth" and "b-teeth" share one model. */
const MODELS = { potty, teeth, face: washFace, dressed: dress, breakfast, shoes, toys, bath, pajamas, story };

export { MODELS, THREE, star };
