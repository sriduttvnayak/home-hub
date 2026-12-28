import { TAU, C, part, ease, group, smooth, flip, mirror, oval, box, strip, curve, cut, eye, cheek, mouth } from "../routine-paper.js";

const { sin, abs } = Math;

export default function milk(coat = "#7a4a35", rim = false) {
  const side = (points, s) => (s < 0 ? flip(points) : points);
  const cow = group([
    // body, legs and hooves
    cut(smooth(mirror([[0, -0.1], [0.34, -0.2], [0.44, -0.6], [0.42, -0.98], [0.1, -1], [0, -0.9]])), C.white, -0.1), cut(smooth([[0.16, -0.36], [0.36, -0.42], [0.39, -0.66], [0.24, -0.72], [0.12, -0.56]]), coat, -0.05),
    ...[-1, 1].flatMap((s) => [
      cut(box(0.32, 0.18, 0.06), coat, -0.04, { x: s * 0.27, y: -0.95 }),
      cut(smooth(side([[0.36, 0.42], [0.62, 0.56], [0.86, 0.46], [0.74, 0.28], [0.46, 0.24]], s)), s < 0 ? coat : C.white, -0.05), cut(smooth(side([[0.48, 0.4], [0.64, 0.47], [0.75, 0.42], [0.66, 0.34]], s)), C.blush, 0),
      cut(smooth(side([[0.12, 0.6], [0.2, 0.9], [0.3, 0.98], [0.36, 0.62]], s)), C.cream, -0.05),
    ]),
    // head: one patch, a pink muzzle
    cut(smooth(mirror([[0, 0.76], [0.36, 0.7], [0.52, 0.36], [0.46, -0.02], [0.3, -0.2], [0, -0.26]])), C.white, 0), cut(smooth([[-0.1, 0.7], [-0.34, 0.65], [-0.47, 0.38], [-0.4, 0.16], [-0.2, 0.14], [-0.06, 0.36]]), coat, 0.045),
    ...(rim ? [cut(oval(0.125, 0.155), C.white, 0.09, { x: -0.23, y: 0.35 })] : []), eye(-0.23, 0.35, 0.13, 1.05), eye(0.23, 0.35, 0.09, 1.05),
    cut(oval(0.45, 0.26), C.blush, 0.09, { y: -0.07 }), ...[-0.15, 0.15].map((x) => cut(oval(0.04, 0.055), "#c2527f", 0.135, { x, y: 0.03 })), mouth(0, -0.13, 0.135, 1.1),
    ...[-0.33, 0.33].map((x) => cheek(x, -0.06, 0.135, 0.8)),
  ]);
  const level = group([cut([[-0.3, 0], [0.3, 0], [0.33, 0.7], [-0.33, 0.7]], C.white)], { pos: [0, 0.06, 0.05] });
  const straw = group([
    cut(strip(curve([[0.16, 0.08], [0.02, 0.62], [-0.1, 1.08], [-0.2, 1.2], [-0.34, 1.18], [-0.5, 1.06]]), 0.1), C.white, 0),
    ...[[0.08, 0.4], [0.015, 0.64], [-0.055, 0.9]].map(([x, y]) => cut(box(0.1, 0.09, 0.005), C.pink, 0.02, { x, y, turn: 0.26 })),
  ]);
  const glass = group([
    cut([[-0.36, 0], [0.36, 0], [0.41, 0.88], [-0.41, 0.88]], "#a9dcf5", -0.05), straw, level,
    cut([[-0.36, 0], [0.36, 0], [0.41, 0.88], [-0.41, 0.88]], "#d8f3ff", 0.1, { transparent: true, opacity: 0.3, depthWrite: false }),
    cut(strip([[-0.41, 0.88], [0.41, 0.88]], 0.08), C.sky, 0.14), cut(strip([[-0.35, 0.02], [0.35, 0.02]], 0.1), C.sky, 0.14), cut(strip([[0.24, 0.2], [0.28, 0.66]], 0.05), C.white, 0.14),
  ], { pos: [0.78, -1.02, 0.1] });
  return {
    group: group([cow, glass]),
    tick(p) { // the cow leans in and sips the glass down, then hops for joy while it fills up again
      const lean = ease(part(p, 0.05, 0.2)) * (1 - ease(part(p, 0.52, 0.64))), sip = ease(part(p, 0.18, 0.54)), fill = ease(part(p, 0.62, 0.92));
      const gulp = sin(part(p, 0.18, 0.54) * TAU * 4), hop = abs(sin(part(p, 0.62, 0.92) * TAU));
      level.scale.y = 1 - 0.85 * (sip - fill);
      straw.rotation.z = 0.02 * gulp;
      cow.position.set(-0.52 + 0.2 * lean, 0.24 * hop + 0.02 * gulp, 0);
      cow.rotation.z = -0.12 * lean;
    },
  };
}
