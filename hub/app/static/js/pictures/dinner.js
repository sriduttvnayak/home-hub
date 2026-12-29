import { TAU, C, swell, part, ease, group, clay, face, egg, limb, puck, loop } from "../routine-kit.js";

const { sin, cos } = Math;

export default function dinner() {
  const mound = [0, 0.12, 0], size = [0.72, 0.52, 0.72];
  const noodles = group([
    clay([egg(mound, size)], C.yellow, { detail: 44 }),
    ...[[0.1, 0.68], [0.3, 0.6], [0.47, 0.42]].map(([y, r], i) => clay([loop([0, y, 0], r, 0.065, [Math.PI / 2 + 0.12 * (i - 1), 0, 0.1 * (1 - i)])], i % 2 ? "#ffe39a" : C.orange, { detail: 34 })),
  ]);
  const top = [0, 0.56, 0], cap = [0.42, 0.2, 0.42];
  const sauce = clay([egg(top, cap), egg([0.26, 0.48, 0.2], [0.16, 0.12, 0.16]), egg([-0.26, 0.46, 0.18], [0.15, 0.13, 0.15])], C.red, { k: 0.12, detail: 36 });
  const broccoli = group([
    clay([limb([0, -0.05, 0], [0, 0.2, 0], 0.09, 0.08)], "#a9e08a", { detail: 22 }), clay([egg([0, 0.36, 0], [0.17, 0.15, 0.17]), egg([-0.15, 0.27, 0.02], [0.13, 0.12, 0.13]), egg([0.15, 0.27, 0.02], [0.13, 0.12, 0.13])], C.green, { k: 0.05, detail: 32 }),
  ], { pos: [-0.86, 0.06, 0.24] });
  const carrot = group([0, 1].map((i) => clay([puck([i * 0.2, i * 0.07, -i * 0.12], 0.16, 0.05, 0.03)], C.orange, { detail: 24 })), { pos: [0.74, 0.02, 0.42] });
  const plate = group([
    clay([puck([0, -0.1, 0], 1.18, 0.06, 0.05)], C.pink, { detail: 50 }), clay([puck([0, -0.05, 0], 1.02, 0.05, 0.04)], C.white, { detail: 46 }),
    noodles, sauce, broccoli, carrot, face([egg(mound, size)], 0.1, 0.95, 0, 0.14),
  ]);
  const fork = group([
    clay([limb([0, 0, 0], [0, 0.75, 0], 0.09, 0.06)], C.purple, { detail: 30 }),
    clay([limb([0, 0.72, 0], [0, 1.02, 0], 0.045, 0.05), limb([-0.13, 1.06, 0], [0.13, 1.06, 0], 0.055), ...[-0.13, 0, 0.13].map((x) => limb([x, 1.06, 0], [x, 1.4, 0], 0.045, 0.035))], C.white, { k: 0.03, detail: 44 }),
  ]);
  return {
    group: group([plate, fork]),
    tick(p) {
      const over = ease(swell(part(p, 0.05, 1)));
      fork.position.set(1.32 - 0.5 * over, -0.1 + 0.45 * over, 0.25);
      fork.rotation.set(0, 0, 0.1 + 0.75 * over + 0.08 * sin(p * TAU * 5) * swell(p));
      noodles.rotation.y = TAU * ease(p);
      broccoli.position.y = 0.06 + 0.4 * swell(part(p, 0.2, 0.6));
      carrot.position.y = 0.02 + 0.35 * swell(part(p, 0.4, 0.8));
      plate.rotation.y = 0.12 * sin(p * TAU) * cos(p);
    },
  };
}
