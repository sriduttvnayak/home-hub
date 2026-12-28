import { TAU, C, swell, part, ease, group, smooth, mirror, oval, box, cut, star, bow, eye, cheek, mouth } from "../routine-paper.js";

const { sin, abs } = Math;

export default function toys() {
  const fur = "#d9924e", tan = "#ffe0b5";
  const bear = group([
    ...[-1, 1].flatMap((s) => [cut(oval(0.19), fur, -0.05, { x: s * 0.36, y: 0.36 }), cut(oval(0.11), C.blush, 0, { x: s * 0.36, y: 0.36 }), cut(oval(0.13, 0.24), fur, 0.05, { x: s * 0.46, y: -0.46, turn: s * 0.9 })]),
    cut(smooth(mirror([[0, -0.2], [0.34, -0.32], [0.42, -0.62], [0.3, -0.84], [0, -0.88]])), fur, -0.05), cut(oval(0.22, 0.24), tan, 0, { y: -0.6 }),
    cut(oval(0.5, 0.44), fur, 0.05, { y: 0.02 }), cut(oval(0.23, 0.17), tan, 0.1, { y: -0.13 }), cut(oval(0.085, 0.06), C.ink, 0.145, { y: -0.06 }), mouth(0, -0.17, 0.145, 0.7),
    ...[-1, 1].flatMap((s) => [eye(s * 0.2, 0.09, 0.1, 0.9), cheek(s * 0.35, -0.08, 0.1, 0.85)]), bow(0.95, C.red, 0, -0.42, 0.15, 0, "#ff8a94"),
  ]);
  const beach = group([
    cut(oval(0.33), C.red, 0), cut(smooth([[-0.07, 0.31], [0.07, 0.31], [0.12, 0], [0.07, -0.31], [-0.07, -0.31], [-0.12, 0]]), C.white, 0.045),
    ...[-1, 1].map((s) => cut(smooth([[0.2, 0.25], [0.29, 0.13], [0.32, 0], [0.29, -0.13], [0.2, -0.25], [0.25, 0]].map(([x, y]) => [s * x, y])), s < 0 ? C.yellow : C.sky, 0.045)), cut(oval(0.06), C.yellow, 0.09, { y: 0.24 }),
  ]);
  const block = group([cut(box(0.58, 0.58, 0.07), C.green, 0), cut(box(0.44, 0.44, 0.05), "#8be3a5", 0.045), star(0.2, C.white, 0.09)]);
  const inside = cut(box(1.84, 0.5, 0.08), "#5a40b8", -0.12, { y: -0.2 });
  const front = group([
    cut(box(2.0, 0.92, 0.12), C.purple, 0), cut(box(2.08, 0.16, 0.07), "#a48bff", 0.05, { y: 0.4 }), star(0.36, C.yellow, 0.05, { y: -0.08 }),
    cut(oval(0.12), C.blush, 0.05, { x: -0.64, y: -0.08 }), cut(oval(0.12), C.sky, 0.05, { x: 0.64, y: -0.08 }),
  ], { pos: [0, -0.58, 0.25] });
  const things = [[bear, 0, 0.42, 0.02, 1], [beach, -0.66, 0.08, -0.04, 0], [block, 0.66, 0.06, -0.04, 2]];
  return {
    group: group([inside, front, ...things.map(([t]) => t)]),
    tick(p) {
      things.forEach(([t, x, y, z, turn]) => { // each toy leaps out and lands back in the box
        const q = part(p, turn * 0.2, turn * 0.2 + 0.5), up = swell(q);
        t.position.set(x, y + up * (turn === 1 ? 0.45 : 0.9), z);
        t.rotation.z = turn === 1 ? 0.25 * sin(q * TAU * 2) : 0.2 + TAU * ease(q) * (turn ? -1 : 1);
      });
      front.scale.y = 1 - 0.05 * abs(sin(p * TAU * 2)) * swell(p);
    },
  };
}
