import { TAU, C, swell, part, ease, group, clay, ball, star, bow, egg, limb, brick, puck } from "../routine-kit.js";

const { PI, sin, abs } = Math;

export default function toys() {
  const fur = "#d9924e", tan = "#ffe0b5", soft = { matte: true };
  const bear = group([
    clay([egg([0, 0.02, 0], [0.46, 0.41, 0.4]), egg([-0.34, 0.34, -0.02], [0.17, 0.17, 0.11]), egg([0.34, 0.34, -0.02], [0.17, 0.17, 0.11]), egg([0, -0.6, 0], [0.4, 0.42, 0.34]), limb([-0.3, -0.42, 0.1], [-0.52, -0.36, 0.4], 0.13), limb([0.3, -0.42, 0.1], [0.52, -0.36, 0.4], 0.13)], fur, { k: 0.07, detail: 60 }, soft),
    clay([egg([-0.34, 0.34, 0.075], [0.1, 0.1, 0.04]), egg([0.34, 0.34, 0.075], [0.1, 0.1, 0.04])], C.blush, { k: 0.01, detail: 44 }, soft),
    clay([egg([0, -0.1, 0.34], [0.2, 0.15, 0.14])], tan, { detail: 26 }, soft), ball(0.07, C.ink, { pos: [0, -0.03, 0.47], scale: [1.2, 0.85, 0.7], glossy: true }),
    ...[-0.19, 0.19].flatMap((x) => [ball(0.068, C.ink, { pos: [x, 0.09, 0.355], scale: [0.9, 1.15, 0.6], glossy: true }), ball(0.024, C.white, { pos: [x + 0.02, 0.125, 0.395] }), ball(0.075, "#ff8fae", { pos: [x * 1.75, -0.07, 0.29], scale: [1, 0.7, 0.4], matte: true })]),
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
