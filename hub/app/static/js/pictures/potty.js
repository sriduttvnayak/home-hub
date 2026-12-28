import { TAU, C, swell, part, ease, group, clay, star, bubbles, egg, limb, rope, brick, puck, loop } from "../routine-kit.js";

const { PI, sin, cos, abs } = Math;

export default function potty() {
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
