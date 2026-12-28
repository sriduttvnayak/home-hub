import { THREE, TAU, C, part, ease, mesh, group, clay, ball, smileShape, onto, eye, egg, limb, rope, puck, loop, custom } from "../routine-kit.js";

const { sin, abs, min } = Math;

export default function milk(coat = "#7a4a35", rims = []) {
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
