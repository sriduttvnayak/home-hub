import { TAU, C, part, ease, group, smooth, flip, mirror, oval, box, strip, curve, cut, eye, cheek, mouth, swell, bubbles, hold, shows } from "../routine-paper.js";

const { PI, sin, abs } = Math;

export default function milk(coat = "#7a4a35", rim = false) {
  const side = (points, s) => (s < 0 ? flip(points) : points);
  const body = group([ // with legs and hooves
    cut(smooth(mirror([[0, -0.1], [0.34, -0.2], [0.44, -0.6], [0.42, -0.98], [0.1, -1], [0, -0.9]])), C.white, -0.1), cut(smooth([[0.16, -0.36], [0.36, -0.42], [0.39, -0.66], [0.24, -0.72], [0.12, -0.56]]), coat, -0.05),
    ...[-1, 1].map((s) => cut(box(0.32, 0.18, 0.06), coat, -0.04, { x: s * 0.27, y: -0.95 })),
  ]);
  const head = group([ // one patch, a pink muzzle
    ...[-1, 1].flatMap((s) => [
      cut(smooth(side([[0.36, 0.42], [0.62, 0.56], [0.86, 0.46], [0.74, 0.28], [0.46, 0.24]], s)), s < 0 ? coat : C.white, -0.05), cut(smooth(side([[0.48, 0.4], [0.64, 0.47], [0.75, 0.42], [0.66, 0.34]], s)), C.blush, 0),
      cut(smooth(side([[0.12, 0.6], [0.2, 0.9], [0.3, 0.98], [0.36, 0.62]], s)), C.cream, -0.05),
    ]),
    cut(smooth(mirror([[0, 0.76], [0.36, 0.7], [0.52, 0.36], [0.46, -0.02], [0.3, -0.2], [0, -0.26]])), C.white, 0), cut(smooth([[-0.1, 0.7], [-0.34, 0.65], [-0.47, 0.38], [-0.4, 0.16], [-0.2, 0.14], [-0.06, 0.36]]), coat, 0.045),
    ...(rim ? [cut(oval(0.125, 0.155), C.white, 0.09, { x: -0.23, y: 0.35 })] : []), eye(-0.23, 0.35, 0.13, 1.05), eye(0.23, 0.35, 0.09, 1.05),
    cut(oval(0.45, 0.26), C.blush, 0.09, { y: -0.07 }), ...[-0.15, 0.15].map((x) => cut(oval(0.04, 0.055), "#c2527f", 0.135, { x, y: 0.03 })), mouth(0, -0.13, 0.135, 1.1),
    ...[-0.33, 0.33].map((x) => cheek(x, -0.06, 0.135, 0.8)),
  ]);
  const cow = group([body, head]);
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
  cow.position.x = -0.52;
  const fizz = bubbles([[0.6, -0.1, 0.35, 0.12], [0.9, -0.1, 0.4, 0.16], [0.75, -0.05, 0.35, 0.1], [0.98, -0.1, 0.38, 0.11], [0.62, -0.05, 0.4, 0.14]], 1);
  const whole = group([cow, glass, fizz.group]);
  /** Lean in and sip the glass down between `from` and `to`, then it fills up again. */
  const drink = (p, from, to) => {
    const lean = hold(p, from - 0.13, from + 0.02, to - 0.02, to + 0.1), gulp = sin(part(p, from, to) * TAU * 4);
    level.scale.y = 1 - 0.85 * (ease(part(p, from, to)) - ease(part(p, to + 0.08, 0.97)));
    straw.rotation.z = 0.02 * gulp;
    cow.position.x += 0.2 * lean;
    cow.position.y += 0.02 * gulp;
    cow.rotation.z = -0.12 * lean;
  };
  return shows(whole, [
    (p) => { // the cow sips the glass down, then hops for joy while it fills up again
      drink(p, 0.18, 0.54);
      cow.position.y += 0.24 * abs(sin(part(p, 0.62, 0.92) * TAU));
    },
    (p) => { // the glass tips itself into the cow's mouth
      const up = hold(p, 0.05, 0.25, 0.6, 0.8);
      glass.position.x -= 0.32 * up;
      glass.position.y += 0.5 * up;
      glass.position.z += 0.15 * up;
      glass.rotation.z = 0.5 * up;
      level.scale.y = 1 - 0.85 * (ease(part(p, 0.24, 0.58)) - ease(part(p, 0.76, 0.96)));
      head.rotation.z = 0.12 * up;
      cow.position.y += 0.03 * sin(part(p, 0.24, 0.58) * TAU * 4);
    },
    (p) => { // it blows bubbles through the straw
      const lean = hold(p, 0.03, 0.18, 0.72, 0.9);
      cow.position.x += 0.2 * lean;
      cow.rotation.z = -0.12 * lean;
      head.scale.x = 1 + 0.05 * sin(p * TAU * 5) * lean;
      level.scale.y = 1 + 0.08 * sin(p * TAU * 7) * lean;
      glass.rotation.z = 0.03 * sin(p * TAU * 6) * lean;
      fizz.tick(part(p, 0.12, 1));
    },
    (p) => { // cow and glass dance together
      const e = swell(p), sway = sin(p * TAU * 2) * e;
      cow.rotation.z = 0.12 * sway;
      cow.position.y += 0.2 * abs(sway);
      head.rotation.z = -0.22 * sway;
      glass.rotation.z = -0.16 * sway;
      glass.position.y += 0.14 * abs(sin(p * TAU * 2 + 1) * e);
    },
    (p) => { // the glass jumps, and the cow nods along
      const q = part(p, 0.05, 0.92), hop = abs(sin(q * PI * 3));
      glass.position.y += 0.55 * hop;
      glass.rotation.z = 0.14 * sin(q * TAU * 3);
      level.scale.y = 1 - 0.14 * hop;
      head.position.y = 0.1 * hop;
      head.rotation.z = -0.1 * swell(q);
    },
    (p) => { // a jump with a full turn, then a quick sip
      const q = part(p, 0.03, 0.42);
      drink(p, 0.55, 0.78);
      cow.position.y += 0.16 * swell(q);
      cow.rotation.y = TAU * ease(q);
    },
  ]);
}
