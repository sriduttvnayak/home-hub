/* Soft-vinyl toy models for the routine chart, one per kind of step.
   Each maker returns { group, tick(p) }: p runs 0..1 through one short show, and 0 and 1 are the same resting pose. */
import * as THREE from "../vendor/three-0.184.0/three.module.min.js";
import { sculpt, touch, egg, limb, rope, brick, puck, loop, custom } from "./routine-clay.js";

const { PI, sin, cos, abs, max, min, hypot, atan2 } = Math;
const TAU = PI * 2;
const C = {
  white: "#fffdfa", cream: "#fff0d2", pink: "#ff5fa2", blush: "#ffb3d1", red: "#ff4d5e", orange: "#ff9a3d", yellow: "#ffd640",
  green: "#5ccf7f", sky: "#4fbdf7", blue: "#5b7cfa", purple: "#8b6cf6", ink: "#2f2140", water: "#7edcff",
};

const swell = (p) => sin(PI * p); // 0 at rest, 1 mid-show
const part = (p, from, to) => min(1, max(0, (p - from) / (to - from))); // progress through one stretch of the show
const ease = (x) => x * x * (3 - 2 * x);

/** `matte` for cloth and fur; everything else has a soft shiny coat. */
function mesh(geometry, color, { pos = [0, 0, 0], rot = [0, 0, 0], scale = 1, matte = false, ...rest } = {}) {
  const m = new THREE.Mesh(geometry, new THREE.MeshPhysicalMaterial({
    color, roughness: matte ? 0.75 : 0.38, clearcoat: matte ? 0 : 0.6, clearcoatRoughness: 0.22, ...rest,
  }));
  m.position.set(...pos);
  m.rotation.set(...rot);
  m.scale.set(...(Array.isArray(scale) ? scale : [scale, scale, scale]));
  m.castShadow = m.receiveShadow = !rest.transparent;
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

const clay = (forms, color, how, look) => mesh(sculpt(forms, how), color, look);
const ball = (r, color, look) => mesh(new THREE.SphereGeometry(r, ...(r < 0.12 ? [20, 14] : [36, 26])), color, look);

/** A chunky five-pointed cookie star. */
const starShape = (() => {
  const wedge = PI / 5, tip = [0.76, 0], dip = [0.4 * cos(wedge), 0.4 * sin(wedge)], ex = dip[0] - tip[0], ey = dip[1] - tip[1];
  const flat = (x, y) => {
    const a = abs(((atan2(x, y) + TAU + wedge) % (2 * wedge)) - wedge), d = hypot(x, y), px = d * cos(a), py = d * sin(a);
    const wx = px - tip[0], wy = py - tip[1], t = min(1, max(0, (wx * ex + wy * ey) / (ex * ex + ey * ey)));
    return hypot(wx - ex * t, wy - ey * t) * (ex * wy - ey * wx > 0 ? -1 : 1);
  };
  return sculpt([custom((x, y, z) => hypot(max(flat(x, y), 0), max(abs(z) - 0.05, 0)) + min(max(flat(x, y), abs(z) - 0.05), 0) - 0.2, [-1, -1, -0.25, 1, 1, 0.25])], { detail: 36 });
})();
const star = (r, color = C.yellow, look = {}) => mesh(starShape, color, { scale: r, ...look });

const bowShape = sculpt([
  egg([-0.22, 0.05, 0], [0.2, 0.15, 0.1], [0, 0, -0.3]), egg([0.22, 0.05, 0], [0.2, 0.15, 0.1], [0, 0, 0.3]), egg([0, 0.01, 0.03], [0.09, 0.1, 0.11]),
  limb([-0.03, -0.04, 0], [-0.15, -0.25, 0.02], 0.05, 0.075), limb([0.03, -0.04, 0], [0.15, -0.25, 0.02], 0.05, 0.075),
], { k: 0.03, cut: [egg([-0.25, 0.05, 0.1], [0.09, 0.06, 0.05], [0, 0, -0.3]), egg([0.25, 0.05, 0.1], [0.09, 0.06, 0.05], [0, 0, 0.3])], soft: 0.03, detail: 40 });
const bow = (size, color, look) => mesh(bowShape, color, { scale: size, ...look });

const smileShape = sculpt([rope([...Array(9)].map((_, i) => { const a = (i / 4 - 1) * 1.05; return [sin(a) * 0.12, -cos(a) * 0.105, 0]; }), 0.026)], { detail: 32 });

/** Lay a small part flat on the skin of the melted `forms`, at x, y as seen from the front. */
function onto(forms, k, thing, x, y, lift = 0) {
  const { point, out } = touch(forms, k, [x, y, 2], [0, 0, -1]);
  thing.position.set(...point.map((q, i) => q + out[i] * lift));
  thing.lookAt(...point.map((q, i) => q + out[i]));
  return thing;
}

const eye = (size = 1) => group([
  ball(0.1, C.ink, { scale: [0.85, 1.15, 0.45] }), ball(0.036, C.white, { pos: [0.026, 0.05, 0.036] }), ball(0.018, C.white, { pos: [-0.03, -0.035, 0.038] }),
], { scale: size });

/** Bright eyes, rosy cheeks and a smile, each resting on the skin of the melted `forms`. */
function face(forms, k, size = 1, x0 = 0, y0 = 0) {
  const put = (thing, x, y, lift) => onto(forms, k, thing, x0 + x * size, y0 + y * size, lift);
  const cheek = (x) => put(ball(0.1, "#ff8fae", { scale: [size, size * 0.68, size * 0.2], matte: true }), x, -0.13, 0.003);
  return group([put(eye(size), -0.27, 0.04), put(eye(size), 0.27, 0.04), cheek(-0.46), cheek(0.46), put(mesh(smileShape, C.ink, { scale: size }), 0, 0, 0.004)]);
}

/** Bubbles that swell, drift up and pop during the show; none at rest. */
function bubbles(spots, rise = 1.1) {
  const all = spots.map(([x, y, z, r]) => ball(r, "#f2fcff", {
    pos: [x, y, z], transparent: true, opacity: 0.78, roughness: 0.05, clearcoat: 1, emissive: "#c4efff", emissiveIntensity: 0.6,
  }));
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
  const lid = group([
    clay([puck([0, 0.05, 0.58], 0.56, 0.075, 0.07, null, 1.1)], C.pink, { detail: 40 }), star(0.27, C.yellow, { pos: [0, -0.02, 0.6], rot: [PI / 2, 0, 0] }),
  ], { pos: [0, 0.2, -0.4] });
  const swirl = clay([rope([...Array(26)].map((_, n) => { const a = n * 0.4, r = 0.08 + n * 0.011; return [cos(a) * r, 0, sin(a) * r]; }), 0.03)], C.white, { detail: 44 }, { pos: [0, 0.045, 0.12], scale: [1, 0.5, 1] });
  const button = group([clay([puck([0, 0, 0], 0.13, 0.06, 0.04)], C.yellow, { detail: 20 })], { pos: [0, 1.1, -0.8] });
  const body = group([
    clay([egg([0, -0.12, 0.12], [0.62, 0.5, 0.68]), limb([0, -0.45, 0], [0, -0.8, 0], 0.3, 0.36), puck([0, -0.93, 0.02], 0.46, 0.08, 0.07), brick([0, -0.15, -0.52], [0.36, 0.3, 0.26], 0.14)], C.white,
      { k: 0.24, cut: [brick([0, 0.6, 0.1], [2, 0.5, 2], 0.01), egg([0, 0.12, 0.12], [0.47, 0.32, 0.53])], detail: 54 }),
    clay([loop([0, 0.13, 0.12], 0.5, 0.105, null, 1.12)], C.pink, { detail: 46 }),
    clay([puck([0, 0.02, 0.12], 0.48, 0.02, 0.02, null, 1.12)], C.water, { detail: 36 }, { roughness: 0.08, clearcoat: 1 }),
    clay([brick([0, 0.6, -0.8], [0.55, 0.44, 0.22], 0.16)], C.white, { detail: 40 }), clay([brick([0, 1.02, -0.8], [0.61, 0.09, 0.27], 0.085)], C.pink, { detail: 40 }),
    swirl, button, lid,
  ], { rot: [0, -0.5, 0] });
  const splash = bubbles([[-0.2, 0.2, 0.5, 0.1], [0.15, 0.2, 0.6, 0.14], [0, 0.25, 0.4, 0.08], [0.3, 0.2, 0.4, 0.1]], 1);
  return {
    group: group([body, splash.group]),
    tick(p) {
      lid.rotation.x = -1.52 + 1.45 * swell(part(p, 0, 0.36));
      button.position.y = 1.1 - 0.06 * swell(part(p, 0.36, 0.5));
      swirl.rotation.y = -TAU * 3 * ease(part(p, 0.42, 1));
      body.scale.set(1, 1 - 0.05 * abs(sin(part(p, 0.4, 0.8) * TAU)), 1);
      splash.tick(part(p, 0.45, 1));
    },
  };
}

function teeth() {
  const shape = [
    egg([0, 0.12, 0], [0.8, 0.62, 0.58]), egg([-0.4, 0.5, 0], [0.42, 0.38, 0.46]), egg([0.4, 0.5, 0], [0.42, 0.38, 0.46]),
    limb([-0.38, -0.2, 0], [-0.4, -0.78, 0], 0.36, 0.2), limb([0.38, -0.2, 0], [0.4, -0.78, 0], 0.36, 0.2),
  ];
  const tooth = group([clay(shape, C.white, { k: 0.3, detail: 56 }), face(shape, 0.3, 1.2, 0, 0.14)], { pos: [-0.36, 0, 0] });
  const brush = group([
    clay([limb([-0.36, 0, 0], [0.42, 0, 0], 0.15), limb([0.4, 0, 0], [1.3, 0, 0], 0.1, 0.17)], C.pink, { k: 0.12, detail: 60 }),
    clay([brick([0, -0.2, 0], [0.42, 0.15, 0.14], 0.05)], C.sky, { detail: 34 }), clay([brick([0, -0.13, 0], [0.43, 0.09, 0.145], 0.04)], C.white, { detail: 34 }),
    clay([egg([-0.22, -0.37, 0], [0.16, 0.12, 0.14]), egg([0, -0.38, 0], [0.18, 0.14, 0.15]), egg([0.22, -0.37, 0], [0.16, 0.12, 0.14])], "#b9f5dc", { k: 0.06, detail: 34 }),
  ]);
  const foam = bubbles([[-0.7, 0.4, 0.8, 0.14], [-0.2, 0.5, 0.85, 0.17], [0.15, 0.3, 0.85, 0.12], [-0.45, 0.6, 0.8, 0.11], [0, 0.6, 0.85, 0.13]], 0.75);
  return {
    group: group([tooth, brush, foam.group], { pos: [-0.05, 0, 0] }),
    tick(p) {
      const near = ease(min(1, swell(p) * 1.8)), scrub = sin(p * TAU * 6) * near;
      brush.position.set(0.68 - 0.76 * near + scrub * 0.26, 0.62 + 0.24 * near, 0.4 + 0.5 * near);
      brush.rotation.set(-0.9 * near, 0.15, -0.95 + 0.85 * near);
      tooth.rotation.z = scrub * 0.07;
      foam.tick(p);
    },
  };
}

function combHair() {
  const skin = "#f2b78f", hair = "#5a3428", silk = { roughness: 0.42, clearcoat: 0.35 };
  const shape = [egg([0, -0.06, 0], [0.74, 0.7, 0.68]), egg([-0.34, -0.26, 0.2], [0.34, 0.3, 0.38]), egg([0.34, -0.26, 0.2], [0.34, 0.3, 0.38])];
  // One full bob: a cap, a thick curtain behind the face, and a front lock each side that flips out at the end
  const mane = [egg([0, 0.12, -0.06], [0.86, 0.82, 0.8]), brick([0, -0.32, -0.2], [0.84, 0.56, 0.42], 0.36), ...[-1, 1].flatMap((s) => [
    limb([s * 0.7, 0.05, 0.14], [s * 0.78, -0.56, 0.16], 0.2, 0.25), limb([s * 0.78, -0.62, 0.16], [s * 1.02, -0.74, 0.2], 0.22, 0.1),
  ])];
  const head = group([
    clay(shape, skin, { k: 0.12, detail: 48 }, { roughness: 0.55, clearcoat: 0.2 }),
    clay(mane, hair, { k: 0.2, cut: [egg([-0.04, -0.42, 0.7], [0.63, 0.86, 0.8], [0, 0, 0.12])], soft: 0.09, detail: 62 }, silk),
    face(shape, 0.12, 1.1, 0, -0.14), ball(0.05, "#e79a78", { pos: [0, -0.15, 0.69], roughness: 0.5 }), bow(1.05, C.pink, { pos: [-0.46, 0.68, 0.42], rot: [-0.5, -0.4, 0.5] }),
  ]);
  const comb = group([clay([
    limb([0.16, 0.42, 0], [0.16, -0.36, 0], 0.115), limb([0.16, -0.36, 0], [0.2, -0.92, 0], 0.1, 0.13),
    ...[...Array(6)].map((_, i) => limb([0.12, 0.42 - i * 0.145, 0], [-0.24, 0.42 - i * 0.145, 0], 0.052, 0.04)),
  ], C.purple, { k: 0.03, detail: 66 }), star(0.11, C.yellow, { pos: [0.19, -0.72, 0.11] })]);
  const shine = [[-0.95, 0.75, 0.17], [0.55, 0.95, 0.14], [-0.1, 1.08, 0.12], [-1.15, -0.1, 0.13]].map(([x, y, r]) => { const s = star(r, "#fff0a0", { pos: [x, y, 0.4] }); s.userData.r = r; return s; });
  return {
    group: group([head, comb, ...shine], { pos: [-0.18, 0, 0], scale: 0.98 }),
    tick(p) { // three long strokes down the hair, then it sparkles
      const near = ease(part(p, 0.04, 0.16)) * (1 - ease(part(p, 0.7, 0.84))), q = part(p, 0.14, 0.72) * 3, stroke = q % 1;
      const down = ease(min(1, stroke / 0.68)) * (1 - ease(part(stroke, 0.68, 1))), away = swell(part(stroke, 0.66, 1));
      comb.position.set(1.36 - near * (0.46 - 0.3 * away), 0.04 + near * (0.42 - 0.75 * down), 0.2 + 0.32 * near);
      comb.rotation.set(0, -0.35 * near, -0.14 + near * (0.14 - 0.12 * down));
      head.rotation.set(0, 0.12 * near, -0.07 * near * down);
      shine.forEach((s, i) => { const t = part(p, 0.66 + i * 0.05, 0.84 + i * 0.05); s.visible = t > 0 && t < 1; s.scale.setScalar(max(0.001, s.userData.r * swell(t))); s.rotation.z = t * 2; });
    },
  };
}

function dress() {
  /** One ruffled layer of skirt: a bell from `top` to `hem` whose folds deepen towards a soft rolled edge. */
  const layer = (top, hem, r0, r1, color, waves, turn) => {
    const line = [...Array(19)].map((_, i) => { const u = i / 18; return [r0 + (r1 - r0) * (0.35 * u + 0.65 * u * u), top + (hem - top) * u, u]; });
    [[0.012, -0.028], [-0.012, -0.045], [-0.04, -0.035], [-0.055, 0]].forEach(([x, y]) => line.push([r1 + x, hem + y, 1]));
    const g = new THREE.LatheGeometry(line.map(([x, y]) => new THREE.Vector2(x, y)), 144), v = g.attributes.position;
    for (let i = 0; i < v.count; i++) {
      const u = line[i % line.length][2], x = v.getX(i), z = v.getZ(i), ripple = cos(atan2(z, x) * waves + turn) * u * u;
      const grow = 1 + (0.075 * ripple) / hypot(x, z);
      v.setXYZ(i, x * grow, v.getY(i) - 0.022 * ripple, z * grow);
    }
    g.computeVertexNormals();
    return mesh(g, color, { side: THREE.DoubleSide, roughness: 0.5, clearcoat: 0.25, rot: [0, PI, 0] });
  };
  const gown = group([
    layer(0.02, -0.98, 0.3, 1, C.pink, 10, 0), layer(0.06, -0.66, 0.3, 0.82, C.blush, 9, 1), layer(0.1, -0.34, 0.29, 0.62, C.pink, 8, 2),
    clay([egg([0, 0.42, 0], [0.4, 0.38, 0.29]), limb([0, 0.05, 0], [0, 0.3, 0], 0.26, 0.3)], C.pink, { k: 0.15, cut: [egg([0, 0.95, 0.05], [0.25, 0.3, 0.26])], detail: 40 }, { roughness: 0.5, clearcoat: 0.25 }),
    ...[-1, 1].map((s) => clay([egg([s * 0.45, 0.58, 0], [0.24, 0.22, 0.22]), egg([s * 0.54, 0.44, 0], [0.17, 0.1, 0.17])], C.blush, { k: 0.08, detail: 30 })),
    clay([loop([0, 0.1, 0], 0.27, 0.075)], C.yellow, { detail: 34 }), bow(1, C.yellow, { pos: [0, 0.1, 0.34] }),
    clay([loop([0, 0.715, 0.02], 0.225, 0.055, [0.12, 0, 0], 0.86)], C.blush, { detail: 34 }), star(0.17, C.yellow, { pos: [0, 0.47, 0.325] }),
  ], { scale: 1.08 });
  const sparkles = [...Array(5)].map((_, i) => star(0.16, "#fff0a0", { pos: [cos(i * 1.26) * 1.3, sin(i * 2.4) * 0.6, 0.2] }));
  return {
    group: group([gown, ...sparkles]),
    tick(p) {
      gown.rotation.y = TAU * 2 * ease(p);
      gown.scale.set(1.08 + 0.14 * swell(p), 1.08 - 0.04 * swell(p), 1.08 + 0.14 * swell(p));
      gown.position.y = 0.1 * swell(p);
      sparkles.forEach((s, i) => { s.scale.setScalar(max(0.001, 0.16 * abs(sin(p * TAU * 1.5 + i)) * swell(p))); s.rotation.z = p * 4; });
    },
  };
}

function breakfast() {
  const colors = [C.yellow, C.pink, C.green, C.orange, C.sky];
  const ringShape = sculpt([loop([0, 0, 0], 0.12, 0.068)], { detail: 24 });
  const loopy = (i) => mesh(ringShape, colors[i % 5], { roughness: 0.6, clearcoat: 0.15 });
  const cereal = [...Array(13)].map((_, i) => {
    const r = loopy(i), a = i * 2.4, d = 0.2 * Math.sqrt(i) + 0.02;
    r.position.set(cos(a) * d, 0.36, sin(a) * d);
    r.rotation.set(sin(i * 3) * 0.45, 0, cos(i * 2) * 0.45);
    return r;
  });
  const berry = (x, z, tilt) => group([
    clay([limb([0, 0.05, 0], [0, -0.12, 0], 0.17, 0.08)], C.red, { detail: 26 }),
    clay([0, 1, 2, 3, 4].map((i) => egg([cos(i * 1.257) * 0.09, 0.2, sin(i * 1.257) * 0.09], [0.09, 0.025, 0.045], [0, -i * 1.257, 0])), C.green, { k: 0.03, detail: 30 }),
  ], { pos: [x, 0.46, z], rot: [tilt, 0, tilt * 0.7] });
  const bite = loopy(1);
  bite.position.set(0, 0.1, 0);
  const spoon = group([
    clay([egg([0, 0, 0], [0.22, 0.09, 0.28])], C.white, { cut: [egg([0, 0.09, 0], [0.18, 0.09, 0.23])], soft: 0.03, detail: 36 }),
    clay([limb([0, 0.02, -0.26], [0, 0.16, -0.62], 0.05, 0.06), limb([0, 0.16, -0.62], [0, 0.2, -1.08], 0.06, 0.1)], C.pink, { k: 0.01, detail: 44 }), bite,
  ]);
  const shell = [0, 0.38, 0], size = [1.04, 1.12, 1.04];
  const bowl = group([
    clay([egg(shell, size), puck([0, -0.72, 0], 0.46, 0.09, 0.07)], C.sky, { k: 0.12, cut: [brick([0, 1.38, 0], [2, 1, 2], 0.01), egg([0, 0.4, 0], [0.92, 0.94, 0.92])], soft: 0.1, detail: 80 }),
    clay([puck([0, 0.26, 0], 0.93, 0.05, 0.03)], C.white, { detail: 44 }), ...cereal, berry(-0.42, 0.42, -0.35), berry(0.28, -0.42, 0.3), face([egg(shell, size)], 0.1, 1.2, 0, -0.14),
  ]);
  return {
    group: group([bowl, spoon]),
    tick(p) {
      const up = ease(swell(part(p, 0.25, 1))), dip = swell(part(p, 0, 0.3));
      spoon.position.set(0.52 - 0.2 * up, 0.56 - 0.16 * dip + 0.56 * up, 0.18 + 0.35 * up);
      spoon.rotation.set(-0.1 + 0.05 * up, -2.3, 0.1 * sin(p * TAU * 2));
      bite.visible = p > 0.2 && p < 0.9;
      cereal.forEach((c, i) => { c.position.y = 0.36 + 0.05 * sin(p * TAU * 3 + i) * swell(p); });
      bowl.rotation.y = 0.12 * sin(p * TAU);
    },
  };
}

function milk(coat = "#7a4a35", rims = []) {
  const soft = { roughness: 0.55, clearcoat: 0.2 };
  const skull = [egg([0, 0.24, 0], [0.5, 0.48, 0.42])], muzzle = [egg([0, 0.0, 0.26], [0.37, 0.24, 0.24])];
  const chest = [egg([0, -0.52, -0.04], [0.42, 0.4, 0.34])];
  const patch = (forms, spots) => clay(forms.map((f) => custom((x, y, z) => f.d(x, y, z) - 0.013, f.box)), coat, { keep: (x, y, z) => min(...spots.map((q) => q.d(x, y, z))), soft: 0.02, detail: 54 }, soft);
  const cow = group([
    clay(skull, C.white, { detail: 40 }, soft), clay(muzzle, C.blush, { detail: 34 }, soft), clay([...chest, limb([-0.2, -0.62, 0.2], [-0.24, -0.86, 0.3], 0.14), limb([0.2, -0.62, 0.2], [0.24, -0.86, 0.3], 0.14)], C.white, { k: 0.08, detail: 44 }, soft),
    patch(skull, [egg([-0.27, 0.42, 0.3], [0.24, 0.27, 0.3])]), patch(chest, [egg([0.3, -0.5, 0.2], [0.2, 0.2, 0.3])]),
    ...[-1, 1].flatMap((s) => [
      clay([egg([s * 0.6, 0.36, -0.04], [0.23, 0.12, 0.09], [0, 0, s * -0.25])], s < 0 ? coat : C.white, { detail: 26 }, soft), clay([egg([s * 0.61, 0.35, 0.03], [0.14, 0.065, 0.05], [0, 0, s * -0.25])], C.blush, { detail: 20 }, soft),
      clay([limb([s * 0.22, 0.64, 0], [s * 0.3, 0.84, 0], 0.09, 0.05)], C.cream, { detail: 18 }), clay([egg([s * 0.25, -0.9, 0.34], [0.16, 0.09, 0.15])], coat, { detail: 20 }, soft),
      onto(skull, 0.1, eye(0.95), s * 0.2, 0.34), onto(muzzle, 0.1, ball(0.04, "#c2527f", { scale: [0.8, 1.1, 0.4] }), s * 0.13, 0.08),
    ]),
    ...rims.map((x) => onto(skull, 0.1, ball(0.135, C.white, { scale: [0.9, 1.12, 0.2] }), x, 0.34)),
    onto(muzzle, 0.1, mesh(smileShape, C.ink, { scale: 1.05 }), 0, -0.02, 0.004),
  ]);
  const level = clay([puck([0, 0.35, 0], 0.325, 0.35, 0.05)], C.white, { detail: 36 });
  const stripes = [0.3, 0.56, 0.82].map((q) => mesh(new THREE.CylinderGeometry(0.063, 0.063, 0.1, 20), C.pink, { pos: [0.13 - q * 0.26, 0.06 + q, 0], rot: [0, 0, 0.254] }));
  const straw = group([clay([rope([[0.13, 0.06, 0], [-0.13, 1.06, 0], [-0.18, 1.12, 0], [-0.25, 1.12, 0], [-0.47, 0.99, 0]], 0.055)], C.white, { detail: 54 }), ...stripes]);
  const glass = group([
    level, straw, clay([puck([0, 0, 0], 0.37, 0.05, 0.045)], C.sky, { detail: 30 }), clay([loop([0, 0.84, 0], 0.355, 0.035)], C.sky, { detail: 44 }),
    mesh(new THREE.CylinderGeometry(0.37, 0.36, 0.84, 48, 1, true), "#d8f3ff", { pos: [0, 0.42, 0], transparent: true, opacity: 0.3, roughness: 0.05, clearcoat: 1, depthWrite: false }),
  ], { pos: [0.74, -0.93, 0.3] });
  return {
    group: group([cow, glass]),
    tick(p) { // the cow leans in and sips the glass down, then hops for joy while it fills up again
      const lean = ease(part(p, 0.05, 0.2)) * (1 - ease(part(p, 0.52, 0.64))), sip = ease(part(p, 0.18, 0.54)), fill = ease(part(p, 0.62, 0.92));
      const gulp = sin(part(p, 0.18, 0.54) * TAU * 4), hop = abs(sin(part(p, 0.62, 0.92) * TAU));
      level.scale.y = 1 - 0.85 * (sip - fill);
      straw.rotation.z = 0.02 * gulp;
      cow.position.set(-0.52 + 0.24 * lean, 0.24 * hop + 0.02 * gulp, 0.12 * lean);
      cow.rotation.set(0.1 * lean, 0.16 + 0.3 * lean, -0.12 * lean);
    },
  };
}

function sunscreen() {
  const spokes = (n, from, to, r0, r1, z, turn = 0) => [...Array(n)].map((_, i) => { const a = (i / n) * TAU + turn; return limb([cos(a) * from, sin(a) * from, z], [cos(a) * to, sin(a) * to, z], r0, r1); });
  // A squeezy tube standing on its cap: round at the bottom, pressed flat at the top
  const tube = group([
    clay([...[-0.33, -0.165, 0, 0.165, 0.33].map((x) => limb([x * 0.3, -0.42, 0], [x, 0.56, 0], 0.27, 0.075)), brick([0, 0.64, 0], [0.45, 0.11, 0.06], 0.05)], C.sky, { k: 0.12, detail: 58 }),
    clay([puck([0, -0.74, 0], 0.29, 0.17, 0.07)], C.white, { detail: 32 }), clay([brick([0, 0.67, 0], [0.475, 0.055, 0.105], 0.05)], C.white, { detail: 40 }),
    group([clay([egg([0, 0, 0], [0.17, 0.17, 0.07])], C.yellow, { detail: 24 }), clay(spokes(8, 0.22, 0.27, 0.036, 0.028, -0.01), C.yellow, { k: 0.01, detail: 48 })], { pos: [0, -0.08, 0.235], rot: [-0.2, 0, 0] }),
  ]);
  const disc = [egg([0, 0, 0], [0.47, 0.47, 0.34])];
  const brow = (s) => onto(disc, 0.1, clay([limb([s * -0.1, -0.05, 0], [s * 0.1, 0.05, 0], 0.036, 0.03)], C.ink, { detail: 24 }), s * 0.17, 0.2, 0.02);
  const sun = group([
    clay(disc, C.yellow, { detail: 42 }), clay(spokes(10, 0.5, 0.68, 0.115, 0.03, -0.04), C.orange, { k: 0.01, detail: 60 }),
    brow(-1), brow(1), ...[-1, 1].flatMap((s) => [onto(disc, 0.1, eye(0.85), s * 0.17, 0.05), onto(disc, 0.1, ball(0.08, C.red, { scale: [1, 0.7, 0.2], matte: true }), s * 0.31, -0.09, 0.003)]),
    onto(disc, 0.1, group([mesh(smileShape, C.ink, { rot: [0, 0, PI], pos: [0, -0.08, 0] })]), 0, -0.13, 0.004),
  ], { pos: [0.66, 0.34, 0] });
  const beam = sculpt([limb([0, 0, 0], [0.12, 0, 0], 0.05, 0.035)], { detail: 18 });
  const beams = [...Array(10)].map((_, i) => mesh(beam, i % 2 ? C.red : C.yellow, { rot: [0, 0, (i / 10) * TAU + TAU / 20] }));
  const blobs = [0.12, 0.09, 0.11].map((r) => ball(r, C.white));
  return {
    group: group([tube, sun, ...beams, ...blobs]),
    tick(p) { // the sun fumes and shoots rays; the tube flips over and squirts cream until it backs off
      const fume = swell(part(p, 0, 0.5)), aim = ease(part(p, 0.32, 0.46)) * (1 - ease(part(p, 0.8, 0.95))), back = ease(part(p, 0.58, 0.68)) * (1 - ease(part(p, 0.82, 0.97)));
      const grow = 1 + 0.1 * fume - 0.2 * back;
      sun.scale.setScalar(grow);
      sun.position.set(0.66 + 0.1 * back, 0.34 + 0.05 * back, 0);
      sun.rotation.z = 0.07 * sin(p * TAU * 8) * fume - 0.15 * back;
      beams.forEach((b, i) => {
        const a = (i / 10) * TAU + TAU / 20, q = (p * 5) % 1, out = min(1, q / 0.65), again = part(q, 0.65, 1);
        const size = (again ? again : 1 - out * out) * (1 - 0.95 * back), r = (again ? 0.6 + 0.1 * again : 0.7 + 0.42 * out) * grow;
        b.scale.setScalar(max(0.001, size));
        b.position.set(sun.position.x + cos(a) * r, sun.position.y + sin(a) * r, 0);
      });
      const squeeze = abs(sin(part(p, 0.46, 0.78) * PI * 3));
      tube.position.set(-0.74 + 0.04 * aim, -0.05 + 0.02 * aim, 0.2 * aim);
      tube.rotation.set(0, 0.14 * (1 - aim), 1.95 * aim);
      tube.scale.set(1 - 0.12 * squeeze, 1, 1 + 0.1 * squeeze);
      blobs.forEach((b, i) => {
        const q = part(p, 0.48 + i * 0.09, 0.6 + i * 0.09);
        b.visible = q > 0 && q < 1;
        b.position.set(0.12 + 0.34 * q, 0.26 + 0.02 * q + 0.12 * swell(q), 0.25 + 0.1 * q);
        b.scale.setScalar(1 + 0.5 * part(q, 0.75, 1));
      });
    },
  };
}

function shoes() {
  const forms = [egg([-0.4, 0.02, 0], [0.36, 0.44, 0.3]), egg([-0.1, -0.08, 0], [0.42, 0.34, 0.3]), egg([0.42, -0.2, 0], [0.42, 0.3, 0.34])];
  const plan = (x, z, grow) => { // the outline of a foot seen from above: narrower at the heel
    const t = min(1, max(0, (x + 0.44) / 0.86));
    return hypot(x - (-0.44 + 0.86 * t), z) - (0.32 + 0.05 * t + grow);
  };
  const slab = (y, h, grow) => custom((x, y0, z) => {
    const a = plan(x, z, grow) + 0.05, b = abs(y0 - y) - h + 0.05;
    return hypot(max(a, 0), max(b, 0)) + min(max(a, b), 0) - 0.05;
  }, [-0.9, y - h, -0.46, 0.9, y + h, 0.46]);
  const cut = [egg([-0.44, 0.52, 0], [0.25, 0.34, 0.18]), brick([0, -0.9, 0], [2, 0.5, 2], 0.01)];
  const upper = sculpt(forms, { k: 0.3, cut, soft: 0.05, detail: 50 });
  const toe = sculpt(forms.map((f) => custom((x, y, z) => f.d(x, y, z) - 0.03, f.box)), { k: 0.3, cut: [cut[1]], keep: (x, y, z) => 0.5 - x + z * z * 0.7, soft: 0.05, detail: 58 });
  const sole = sculpt([slab(-0.44, 0.115, 0.03)], { detail: 74 }), stripe = sculpt([slab(-0.435, 0.05, 0.045)], { detail: 92 });
  const lift = (x, z) => { const { point, out } = touch(forms, 0.3, [x, 1.2, z], [0, -1, 0]); return point.map((q, i) => q + out[i] * 0.018); };
  const laces = sculpt([0, 1, 2].map((i) => rope([-2, -1, 0, 1, 2].map((n) => lift(-0.04 + i * 0.15, n * 0.075)), 0.042)), { k: 0.01, detail: 48 });
  const knot = lift(-0.12, 0);
  const shoe = (x, z) => {
    const s = group([
      mesh(upper, C.pink, { roughness: 0.45 }), mesh(toe, C.white), mesh(sole, C.white), mesh(stripe, C.sky), mesh(laces, C.white, { matte: true }),
      clay([loop([-0.44, 0.33, 0], 0.2, 0.075, [0, 0, -0.16], 0.86)], C.blush, { detail: 34 }, { matte: true }), bow(0.8, C.yellow, { pos: [knot[0] + 0.02, knot[1] + 0.05, 0], rot: [-0.95, PI / 2, 0, "YXZ"] }),
      star(0.19, C.yellow, { pos: [-0.3, -0.02, 0.33] }), star(0.19, C.yellow, { pos: [-0.3, -0.02, -0.33], rot: [0, PI, 0] }),
    ]);
    s.userData = { x, z };
    return s;
  };
  const pair = [shoe(0.12, 0.46), shoe(-0.12, -0.46)];
  return {
    group: group(pair, { rot: [0, -0.6, 0], scale: 1.32 }),
    tick(p) {
      pair.forEach((s, i) => { // hop, hop: one foot then the other
        const hop = max(0, sin((p * 3 + i * 0.5) * TAU)) * min(1, swell(p) * 3);
        s.position.set(s.userData.x, hop * 0.45, s.userData.z);
        s.rotation.z = hop * 0.35;
      });
    },
  };
}

function toys() {
  const fur = "#d9924e", tan = "#ffe0b5", soft = { matte: true };
  const bear = group([
    clay([egg([0, 0.02, 0], [0.46, 0.41, 0.4]), egg([-0.34, 0.34, -0.02], [0.17, 0.17, 0.11]), egg([0.34, 0.34, -0.02], [0.17, 0.17, 0.11]), egg([0, -0.6, 0], [0.4, 0.42, 0.34]), limb([-0.3, -0.42, 0.1], [-0.52, -0.36, 0.4], 0.13), limb([0.3, -0.42, 0.1], [0.52, -0.36, 0.4], 0.13)], fur, { k: 0.07, detail: 60 }, soft),
    clay([egg([-0.34, 0.34, 0.075], [0.1, 0.1, 0.04]), egg([0.34, 0.34, 0.075], [0.1, 0.1, 0.04])], C.blush, { k: 0.01, detail: 44 }, soft),
    clay([egg([0, -0.1, 0.34], [0.2, 0.15, 0.14])], tan, { detail: 26 }, soft), ball(0.07, C.ink, { pos: [0, -0.03, 0.47], scale: [1.2, 0.85, 0.7] }),
    ...[-0.19, 0.19].flatMap((x) => [ball(0.068, C.ink, { pos: [x, 0.09, 0.355], scale: [0.9, 1.15, 0.6] }), ball(0.024, C.white, { pos: [x + 0.02, 0.125, 0.395] }), ball(0.075, "#ff8fae", { pos: [x * 1.75, -0.07, 0.29], scale: [1, 0.7, 0.4], matte: true })]),
    bow(0.9, C.red, { pos: [0, -0.34, 0.37] }),
  ]);
  const beach = group([ball(0.3, C.red), clay([egg([0, 0, 0], [0.314, 0.314, 0.314])], C.white, { cut: [brick([0, 0.6, 0], [1, 0.52, 1], 0.01), brick([0, -0.6, 0], [1, 0.52, 1], 0.01)], soft: 0.02, detail: 48 }), ball(0.09, C.yellow, { pos: [0, 0.26, 0], scale: [1, 0.6, 1] })], { rot: [0, 0, 0] });
  const block = group([clay([brick([0, 0, 0], [0.25, 0.25, 0.25], 0.085)], C.green, { detail: 30 }), ...[[0, 0, 0.25, 0, 0], [0.25, 0, 0, 0, PI / 2], [0, 0.25, 0, -PI / 2, 0]].map(([x, y, z, rx, ry]) => star(0.17, C.white, { pos: [x, y, z], rot: [rx, ry, 0] }))]);
  const crate = group([
    clay([brick([0, 0, 0], [0.98, 0.45, 0.62], 0.17)], C.purple, { cut: [brick([0, 0.4, 0], [0.82, 0.6, 0.46], 0.12)], soft: 0.08, detail: 60 }),
    star(0.34, C.yellow, { pos: [0, -0.03, 0.64] }), ...[-0.6, 0.6].map((x) => clay([puck([x, -0.03, 0.61], 0.11, 0.045, 0.04, [PI / 2, 0, 0])], x < 0 ? C.blush : C.sky, { detail: 20 })),
  ], { pos: [0, -0.55, 0] });
  const things = [[bear, 0, 0.42, 0.02, 1], [beach, -0.62, 0.06, 0.05, 0], [block, 0.62, 0.02, 0.05, 2]];
  return {
    group: group([crate, ...things.map(([t]) => t)], { rot: [0, 0.22, 0] }),
    tick(p) {
      things.forEach(([t, x, y, z, turn]) => { // each toy leaps out and lands back in the box
        const q = part(p, turn * 0.2, turn * 0.2 + 0.5), up = swell(q);
        t.position.set(x, y + up * (turn === 1 ? 0.45 : 0.9), z);
        t.rotation.set(turn === 1 ? 0 : TAU * ease(q), 0, turn === 1 ? 0.25 * sin(q * TAU * 2) : 0.3);
      });
      crate.scale.y = 1 - 0.05 * abs(sin(p * TAU * 2)) * swell(p);
    },
  };
}

function bath() {
  const duck = group([
    clay([egg([0, 0, 0], [0.44, 0.3, 0.34]), egg([0.24, 0.4, 0], [0.28, 0.27, 0.26]), limb([-0.3, 0.05, 0], [-0.52, 0.24, 0], 0.16, 0.05)], C.yellow, { k: 0.14, detail: 50 }),
    clay([egg([0.53, 0.35, 0], [0.16, 0.05, 0.13]), egg([0.5, 0.31, 0], [0.12, 0.045, 0.1])], C.orange, { k: 0.02, detail: 26 }),
    ...[-1, 1].flatMap((s) => [
      clay([limb([0.06, 0.02, s * 0.31], [-0.24, 0.1, s * 0.33], 0.12, 0.05)], "#ffbe1a", { detail: 24 }),
      ball(0.05, C.ink, { pos: [0.4, 0.47, s * 0.19], scale: [0.8, 1.1, 0.6] }), ball(0.018, C.white, { pos: [0.42, 0.495, s * 0.217] }), ball(0.055, "#ff9a7a", { pos: [0.41, 0.36, s * 0.215], scale: [0.9, 0.6, 0.35], matte: true }),
    ]),
  ]);
  const suds = clay([...Array(15)].map((_, i) => {
    const a = (i / 15) * TAU, r = 0.17 + (i % 3) * 0.045;
    return egg([cos(a) * 0.93, 0.02 + (i % 2) * 0.05, sin(a) * 0.5], [r, r, r]);
  }), C.white, { k: 0.07, detail: 60 }, { matte: true, emissive: "#ffffff", emissiveIntensity: 0.08 });
  const tub = group([
    clay([egg([0, 0.02, 0], [1.2, 0.76, 0.76])], C.white, { cut: [brick([0, 1.02, 0], [3, 1, 3], 0.01), egg([0, 0.12, 0], [1.08, 0.66, 0.66])], soft: 0.05, detail: 64 }),
    clay([custom((x, y, z) => hypot((hypot(x / 1.6, z) - 0.755) * 1.15, y - 0.02) - 0.095, [-1.36, -0.08, -0.87, 1.36, 0.12, 0.87])], C.pink, { detail: 60 }),
    clay([custom((x, y, z) => max((hypot(x / 1.6, z) - 0.72) * 0.9, abs(y + 0.03) - 0.03), [-1.2, -0.1, -0.76, 1.2, 0.06, 0.76])], C.water, { detail: 44 }, { roughness: 0.08, clearcoat: 1 }),
    ...[[-0.66, 0.36], [0.66, 0.36], [-0.66, -0.36], [0.66, -0.36]].map(([x, z]) => clay([limb([x * 0.9, -0.5, z * 0.9], [x, -0.72, z], 0.14, 0.1), egg([x * 1.05, -0.78, z * 1.08], [0.15, 0.1, 0.14])], C.yellow, { k: 0.08, detail: 24 })),
    clay([rope([[-1.16, 0.02, 0], [-1.17, 0.5, 0], ...[...Array(9)].map((_, i) => { const a = PI - (i / 8) * PI; return [-0.98 + cos(a) * 0.19, 0.55 + sin(a) * 0.19, 0]; }), [-0.79, 0.46, 0]], 0.085)], C.yellow, { detail: 50 }),
    ...[-1, 1].map((s) => clay([egg([-1.17, 0.3, s * 0.17], [0.1, 0.1, 0.1])], s < 0 ? C.red : C.sky, { detail: 18 })),
  ]);
  const pops = bubbles([[-0.8, 0.3, 0.3, 0.14], [-0.4, 0.3, 0.45, 0.11], [0.75, 0.3, 0.35, 0.18], [0.4, 0.3, 0.45, 0.11], [-0.65, 0.4, 0, 0.13], [0.9, 0.4, 0, 0.1]], 0.95);
  return {
    group: group([tub, suds, duck, pops.group], { rot: [0, -0.2, 0] }),
    tick(p) {
      const e = swell(p);
      duck.position.set(0.08 + 0.42 * sin(p * TAU) * e, 0.28 + 0.13 * abs(sin(p * TAU * 3)) * e, 0.05);
      duck.rotation.set(0, -0.35 + TAU * ease(p), 0.16 * sin(p * TAU * 3) * e);
      suds.scale.set(1, 1 + 0.18 * sin(p * TAU * 3) * e, 1);
      pops.tick(p);
    },
  };
}

function pajamas() {
  const cloth = { roughness: 0.55, clearcoat: 0.2 };
  const top = group([
    clay([brick([0, 0, 0], [0.42, 0.46, 0.2], 0.17), limb([-0.32, 0.28, 0], [-0.66, 0, 0], 0.2, 0.18), limb([0.32, 0.28, 0], [0.66, 0, 0], 0.2, 0.18)], C.blue, { k: 0.1, cut: [egg([0, 0.56, 0.06], [0.2, 0.2, 0.3])], detail: 60 }, cloth),
    ...[-1, 1].flatMap((s) => [
      clay([puck([s * 0.755, -0.075, 0], 0.215, 0.075, 0.06, [0, 0, s * 0.89])], C.cream, { detail: 28 }, cloth),
      clay([puck([s * 0.81, -0.12, 0], 0.15, 0.04, 0.03, [0, 0, s * 0.89])], "#2f3f9e", { detail: 20 }, cloth),
      clay([limb([s * 0.05, 0.27, 0.2], [s * 0.2, 0.45, 0.12], 0.05, 0.075), limb([s * 0.05, 0.27, 0.2], [s * 0.24, 0.32, 0.18], 0.045, 0.05)], C.cream, { k: 0.09, detail: 30 }, cloth),
    ]),
    ...[0.12, -0.1, -0.32].map((y) => ball(0.052, C.white, { pos: [0, y, 0.2], scale: [1, 1, 0.55] })), star(0.15, C.yellow, { pos: [-0.24, -0.02, 0.2] }), star(0.12, C.yellow, { pos: [0.24, -0.24, 0.2] }), star(0.1, C.yellow, { pos: [0.25, 0.1, 0.2] }),
  ], { pos: [0, 0.52, 0.06] });
  const pants = group([
    clay([brick([0, 0.18, 0], [0.41, 0.19, 0.19], 0.15), limb([-0.2, 0.1, 0], [-0.24, -0.58, 0], 0.2, 0.19), limb([0.2, 0.1, 0], [0.24, -0.58, 0], 0.2, 0.19)], "#4866ee", { k: 0.07, cut: [brick([0, -1.12, 0], [2, 0.5, 2], 0.01)], soft: 0.05, detail: 54 }, cloth),
    ...[-0.24, 0.24].map((x) => clay([puck([x, -0.6, 0], 0.215, 0.075, 0.06)], C.cream, { detail: 26 }, cloth)), clay([brick([0, 0.27, 0], [0.43, 0.075, 0.215], 0.07)], C.cream, { detail: 34 }, cloth), bow(0.6, C.yellow, { pos: [0, 0.27, 0.25] }),
    star(0.14, C.yellow, { pos: [-0.24, -0.16, 0.2] }), star(0.12, C.yellow, { pos: [0.24, -0.34, 0.2] }),
  ], { pos: [0, -0.3, 0] });
  const moon = group([clay([egg([0, 0, 0], [0.46, 0.46, 0.2])], C.yellow, { cut: [egg([0.26, 0.06, 0], [0.36, 0.36, 0.6])], soft: 0.08, detail: 40 }, { emissive: "#ffb300", emissiveIntensity: 0.12 })], { pos: [1.2, 0.72, -0.1] });
  const twinkles = [[-1.2, 0.86, 0.2], [-1.08, -0.4, 0.15], [1.12, -0.35, 0.17]].map(([x, y, r]) => { const s = star(r, "#ffe680", { pos: [x, y, -0.1] }); s.userData.r = r; return s; });
  return {
    group: group([top, pants, moon, ...twinkles], { rot: [0, -0.16, 0] }),
    tick(p) {
      const e = swell(p), sway = sin(p * TAU * 2) * e;
      top.rotation.set(0, 0.5 * sway, 0.1 * sway);
      top.position.y = 0.52 + 0.14 * abs(sin(p * TAU * 2)) * e;
      pants.rotation.set(0, -0.4 * sway, -0.09 * sway);
      moon.rotation.z = -0.3 + 0.5 * sway;
      twinkles.forEach((s, i) => { s.scale.setScalar(s.userData.r * (1 + 0.5 * sin(p * TAU * 3 + i * 2) * e)); s.rotation.z = p * TAU * 0.4; });
    },
  };
}

function story() {
  const rise = (x) => 0.15 * sin(min(1, abs(x) / 1.02) * PI * 0.88); // how the open pages curve up from the middle
  const leaf = () => { // one page to turn, hinged at the spine
    const g = new THREE.PlaneGeometry(1, 1.24, 18, 1), v = g.attributes.position;
    for (let i = 0; i < v.count; i++) { const x = v.getX(i) + 0.5; v.setX(i, x); v.setZ(i, rise(x)); }
    g.computeVertexNormals();
    return mesh(g, C.cream, { side: THREE.DoubleSide, matte: true, pos: [0, 0, 0.2] });
  };
  const turning = [leaf(), leaf()];
  const block = (s) => custom((x, y, z) => {
    const a = abs(x - s * 0.53) - 0.5 + 0.05, b = abs(y) - 0.64 + 0.05, c = abs(z - 0.02 - rise(x) * 0.5) - 0.1 - rise(x) * 0.5 + 0.05;
    return (hypot(max(a, 0), max(b, 0), max(c, 0)) + min(max(a, b, c), 0) - 0.05) * 0.85;
  }, [s < 0 ? -1.06 : 0, -0.68, -0.14, s < 0 ? 0 : 1.06, 0.68, 0.34]);
  const onPage = (x, y, lift = 0.125) => [x, y, rise(x) + lift];
  const line = (x, y, w) => clay([rope([-1, -0.5, 0, 0.5, 1].map((n) => onPage(x + n * w, y)), 0.032)], "#c3b1ee", { detail: 40 }, { matte: true });
  const bend = (r, color) => clay([rope([...Array(19)].map((_, n) => { const a = (n / 18) * PI; return onPage(-0.53 + cos(a) * r, -0.06 + sin(a) * r); }), 0.05)], color, { detail: 46 });
  const book = group([
    clay([brick([-0.58, 0, -0.1], [0.6, 0.75, 0.07], 0.065), brick([0.58, 0, -0.1], [0.6, 0.75, 0.07], 0.065), limb([0, -0.66, -0.1], [0, 0.66, -0.1], 0.09)], C.pink, { k: 0.05, detail: 60 }),
    clay([block(-1)], C.white, { detail: 46 }, { matte: true }), clay([block(1)], C.white, { detail: 46 }, { matte: true }), ...turning,
    bend(0.35, C.red), bend(0.25, C.yellow), bend(0.15, C.sky),
    ...[-0.86, -0.2].map((x) => clay([egg([x - 0.08, -0.08, rise(x) + 0.14], [0.1, 0.08, 0.07]), egg([x + 0.07, -0.07, rise(x) + 0.14], [0.12, 0.1, 0.08])], "#d9f1ff", { k: 0.05, detail: 24 }, { matte: true })),
    line(-0.53, -0.36, 0.26), line(0.53, 0.3, 0.3), line(0.53, 0.06, 0.3), line(0.5, -0.18, 0.27), star(0.15, C.yellow, { pos: [0.53, -0.42, rise(0.53) + 0.14] }),
    clay([rope([[0.02, 0.6, 0.03], [0.02, -0.6, 0.06], [0.04, -0.72, 0.04], [0.08, -0.82, 0], [0.12, -0.92, -0.04]], 0.05)], C.purple, { detail: 54 }),
  ], { rot: [-0.7, 0, 0], pos: [0, -0.2, 0], scale: 1.08 });
  const magic = [[C.yellow, -0.5], [C.pink, 0], [C.sky, 0.5], [C.green, -0.2], [C.yellow, 0.3]].map(([c, x]) => { const s = star(0.2, c); s.userData.x = x; return s; });
  return {
    group: group([book, ...magic], { scale: 1.1 }),
    tick(p) {
      turning.forEach((t, i) => {
        const q = ease(part(p, 0.05 + i * 0.3, 0.55 + i * 0.3));
        t.visible = q > 0 && q < 1;
        t.rotation.y = -PI * q;
        t.scale.z = 1 - 2 * q || 0.001;
      });
      book.position.y = -0.2 + 0.07 * swell(p);
      magic.forEach((s, i) => {
        const q = part(p, 0.1 + i * 0.1, 0.55 + i * 0.1);
        s.visible = q > 0 && q < 1;
        s.position.set(s.userData.x * (0.6 + q), q * 1.1, 0.5);
        s.scale.setScalar(max(0.001, 0.2 * swell(q)));
        s.rotation.set(0, q * TAU, 0);
      });
    },
  };
}

/** By step id without its routine prefix, so "m-teeth" and "b-teeth" share one model; a full id gives one step its own. */
const MODELS = { potty, teeth, hair: combHair, dressed: dress, breakfast, milk, sunscreen, shoes, toys, bath, pajamas, story,
  "b-milk": () => milk("#26262e", [-0.2]), // a black and white cow; the white rim keeps the eye visible on its patch
};

export { MODELS, THREE, star };
