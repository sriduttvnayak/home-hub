import { TAU, C, swell, group, smooth, mirror, oval, box, strip, curve, cut, eye, cheek, bubbles, part, ease, hold, shows } from "../routine-paper.js";

const { PI, sin, abs } = Math;

export default function bath() {
  const duck = group([
    cut(smooth([[0.44, 0.26], [0.7, 0.34], [0.78, 0.24], [0.62, 0.16], [0.44, 0.16]]), C.orange, -0.05),
    cut(smooth([[-0.62, 0.22], [-0.4, 0.06], [-0.1, 0.08], [0.02, 0.24], [0.0, 0.48], [0.16, 0.66], [0.4, 0.62], [0.52, 0.42], [0.46, 0.18], [0.44, -0.1], [0.24, -0.34], [-0.2, -0.36], [-0.5, -0.18]]), C.yellow, 0),
    cut(smooth([[-0.34, 0.0], [-0.1, 0.02], [0.14, -0.06], [0.04, -0.22], [-0.16, -0.24]]), "#ffb91a", 0.05), eye(0.28, 0.42, 0.05, 0.85), cheek(0.36, 0.24, 0.05, 0.75, "#ff9a7a"),
  ], { scale: 1.05 });
  const puffs = (list, color, z) => list.map(([x, y, r]) => cut(oval(r, r, 26), color, z, { x, y }));
  const suds = group([
    ...puffs([[-0.98, 0.1, 0.2], [-0.62, 0.14, 0.24], [0.66, 0.14, 0.24], [1.0, 0.1, 0.2], [0.3, 0.06, 0.2], [-0.24, 0.06, 0.2]], "#dcecff", 0),
    ...puffs([[-0.82, 0.04, 0.21], [-0.44, 0.02, 0.2], [-0.04, 0, 0.19], [0.46, 0.02, 0.2], [0.84, 0.05, 0.22]], C.white, 0.05),
  ], { pos: [0, 0.0, 0.1] });
  const tub = group([
    cut(strip(curve([[-1.12, -0.1], [-1.13, 0.5], [-1.06, 0.72], [-0.9, 0.76], [-0.78, 0.66], [-0.76, 0.5]]), 0.17), "#ffc21f", -0.1), cut(oval(0.11), C.red, -0.05, { x: -1.13, y: 0.36 }), cut(oval(0.05), C.white, 0, { x: -1.13, y: 0.36 }),
    ...[-1, 1].map((s) => cut(smooth([[0.52, -0.6], [0.82, -0.56], [0.88, -0.84], [0.98, -0.98], [0.66, -1.0], [0.6, -0.84]].map(([x, y]) => [s * x, y])), C.yellow, 0.16)),
    cut(smooth(mirror([[0, 0.0], [0.9, 0.0], [1.22, -0.04], [1.14, -0.42], [0.84, -0.72], [0.4, -0.8], [0, -0.81]])), C.white, 0.21), cut(strip(curve([[-1.0, -0.36], [-0.8, -0.58], [-0.5, -0.68]]), 0.07), "#d5dcf0", 0.255),
    cut(box(2.72, 0.2, 0.1), C.pink, 0.28, { y: -0.04 }), cut(box(2.4, 0.05, 0.02), "#ff9cc6", 0.325, { y: 0 }),
  ]);
  const pops = bubbles([[-0.8, 0.2, 0.4, 0.14], [-0.4, 0.2, 0.45, 0.11], [0.75, 0.2, 0.42, 0.18], [0.4, 0.2, 0.45, 0.11], [-0.65, 0.3, 0.38, 0.13], [0.9, 0.3, 0.38, 0.1]], 0.95);
  duck.position.set(0.08, 0.3, 0);
  const whole = group([tub, suds, duck, pops.group]);
  return shows(whole, [
    (p) => { // the duck paddles from side to side through the suds
      const e = swell(p);
      duck.position.x += 0.4 * sin(p * TAU) * e;
      duck.position.y += 0.12 * abs(sin(p * TAU * 3)) * e;
      duck.rotation.z = 0.2 * sin(p * TAU * 3) * e;
      suds.scale.y = 1 + 0.18 * sin(p * TAU * 3) * e;
      pops.tick(p);
    },
    (p) => { // it dives under and leaps out again
      const under = hold(p, 0.06, 0.24, 0.42, 0.52), leap = swell(part(p, 0.48, 0.86));
      duck.position.y += 0.5 * leap - 0.72 * under;
      duck.scale.multiplyScalar(1 - 0.3 * under);
      duck.rotation.z = -0.6 * swell(part(p, 0.04, 0.3)) + 0.35 * sin(part(p, 0.48, 0.86) * TAU);
      suds.scale.y = 1 + 0.35 * swell(part(p, 0.44, 0.64)) + 0.3 * swell(part(p, 0.8, 0.96));
      pops.tick(part(p, 0.15, 0.95));
    },
    (p) => { // it twirls on the water
      const e = swell(p);
      duck.rotation.y = TAU * 2 * ease(p);
      duck.position.y += 0.22 * e;
      suds.scale.x = 1 + 0.06 * sin(p * TAU * 4) * e;
      pops.tick(p);
    },
    (p) => { // three belly flops, each one splashing
      const q = part(p, 0.06, 0.9), hop = abs(sin(q * PI * 3));
      duck.position.y += 0.4 * hop;
      duck.rotation.z = 0.3 * sin(q * TAU * 3);
      suds.scale.y = 1 + 0.4 * (1 - hop) * swell(q);
      pops.tick(part(p, 0.25, 1));
    },
    (p) => { // the foam grows into a hill and carries the duck up
      const up = hold(p, 0.05, 0.42, 0.62, 0.95);
      suds.scale.y = 1 + 1.5 * up;
      duck.position.y += 0.5 * up;
      duck.rotation.z = 0.12 * sin(p * TAU * 3) * up;
      pops.tick(p);
    },
    (p) => { // the tub rocks like a boat, and the duck keeps its balance
      const sway = sin(p * TAU * 2) * swell(p);
      whole.rotation.z = 0.13 * sway;
      whole.position.y = 0.12 * abs(sway);
      duck.rotation.z = -0.28 * sway;
      duck.position.x -= 0.35 * sway;
      suds.position.x = -0.05 * sway;
      pops.tick(p);
    },
  ]);
}
