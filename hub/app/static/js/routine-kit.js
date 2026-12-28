/* Shared parts for the routine pictures in pictures/: palette, finishes, faces, bows, stars and timing helpers. */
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

/** Soft modeling clay by default, `matte` for cloth and fur, `glossy` for eyes. */
function mesh(geometry, color, { pos = [0, 0, 0], rot = [0, 0, 0], scale = 1, matte = false, glossy = false, ...rest } = {}) {
  const m = new THREE.Mesh(geometry, new THREE.MeshPhysicalMaterial({
    color, roughness: matte ? 0.75 : glossy ? 0.38 : 0.62, clearcoat: matte ? 0 : glossy ? 0.6 : 0.12, clearcoatRoughness: glossy ? 0.22 : 0.5, ...rest,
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
  ball(0.1, C.ink, { scale: [0.85, 1.15, 0.45], glossy: true }), ball(0.036, C.white, { pos: [0.026, 0.05, 0.036] }), ball(0.018, C.white, { pos: [-0.03, -0.035, 0.038] }),
], { scale: size });

/** Bright eyes, rosy cheeks and a smile (unless the picture brings its own mouth), each resting on the skin of the melted `forms`. */
function face(forms, k, size = 1, x0 = 0, y0 = 0, smile = true) {
  const put = (thing, x, y, lift) => onto(forms, k, thing, x0 + x * size, y0 + y * size, lift);
  const cheek = (x) => put(ball(0.1, "#ff8fae", { scale: [size, size * 0.68, size * 0.2], matte: true }), x, -0.13, 0.003);
  return group([put(eye(size), -0.27, 0.04), put(eye(size), 0.27, 0.04), cheek(-0.46), cheek(0.46), ...(smile ? [put(mesh(smileShape, C.ink, { scale: size }), 0, 0, 0.004)] : [])]);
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

export {
  THREE, TAU, C, swell, part, ease, mesh, group, clay, ball, star, bow, smileShape, onto, eye, face, bubbles,
  sculpt, touch, egg, limb, rope, brick, puck, loop, custom,
};
