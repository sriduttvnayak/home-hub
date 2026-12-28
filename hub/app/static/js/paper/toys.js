import { TAU, C, swell, part, ease, group, smooth, mirror, oval, box, cut, star, bow, eye, cheek, mouth, hold, shows } from "../routine-paper.js";

const { PI, sin, abs } = Math;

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
  bear.position.set(0, 0.42, 0.02);
  beach.position.set(-0.66, 0.08, -0.04);
  block.position.set(0.66, 0.06, -0.04);
  bear.rotation.z = 0;
  beach.rotation.z = block.rotation.z = 0.2;
  const whole = group([inside, front, beach, block, bear]);
  const thump = (p) => { front.scale.y = 1 - 0.05 * abs(sin(p * TAU * 2)) * swell(p); };
  return shows(whole, [
    (p) => { // each toy leaps out and lands back in the box
      [[beach, 0], [bear, 1], [block, 2]].forEach(([t, turn]) => {
        const q = part(p, turn * 0.2, turn * 0.2 + 0.5);
        t.position.y += swell(q) * (turn === 1 ? 0.45 : 0.9);
        t.rotation.z += turn === 1 ? 0.25 * sin(q * TAU * 2) : TAU * ease(q) * (turn ? -1 : 1);
      });
      thump(p);
    },
    (p) => { // ball and block swap sides over the bear's head, and swap back
      const over = hold(p, 0.05, 0.45, 0.55, 0.95), high = swell(part(p, 0.05, 0.45)) + swell(part(p, 0.55, 0.95));
      beach.position.x += 1.32 * over;
      block.position.x -= 1.32 * over;
      beach.position.y += 1.05 * high;
      block.position.y += 0.6 * high;
      beach.rotation.z -= TAU * over;
      block.rotation.z += TAU * over;
      bear.position.y -= 0.12 * high;
      thump(p);
    },
    (p) => { // the box shakes, and the toys rattle inside
      const e = swell(p);
      whole.rotation.z = 0.09 * sin(p * TAU * 5) * e;
      whole.position.y = 0.12 * abs(sin(p * TAU * 2.5)) * e;
      [beach, bear, block].forEach((t, i) => { t.position.y += 0.2 * abs(sin(p * TAU * 2.5 + i * 0.9)) * e; t.rotation.z += 0.2 * sin(p * TAU * 5 + i * 2) * e; });
    },
    (p) => { // peekaboo: the bear ducks into the box and springs out
      const down = hold(p, 0.05, 0.25, 0.42, 0.5), up = swell(part(p, 0.46, 0.84));
      bear.position.y += 0.42 * up - 0.95 * down;
      bear.scale.setScalar(1 - 0.4 * down);
      bear.rotation.z = 0.14 * sin(part(p, 0.46, 0.84) * TAU);
      [beach, block].forEach((t, i) => { t.rotation.z += (i ? -0.4 : 0.4) * down; });
      front.scale.y = 1 - 0.07 * swell(part(p, 0.4, 0.55));
    },
    (p) => { // the bear balances the ball on its head
      const on = hold(p, 0.05, 0.3, 0.7, 0.95), sway = sin(p * TAU * 3) * on;
      beach.position.x += (0.66 - 0.16 * sway) * on;
      beach.position.y += 0.96 * on + 0.25 * swell(part(p, 0.05, 0.3)) + 0.25 * swell(part(p, 0.7, 0.95));
      beach.position.z += 0.12 * on;
      beach.rotation.z -= TAU * on;
      bear.rotation.z = 0.12 * sway;
      bear.position.y -= 0.14 * on;
      block.rotation.z += 0.1 * sway;
    },
    (p) => { // all three dance
      const e = swell(p), sway = sin(p * TAU * 2) * e;
      bear.rotation.z = 0.24 * sway;
      bear.position.y += 0.24 * abs(sway);
      beach.position.y += 0.3 * abs(sin(p * TAU * 2 + 1.2)) * e;
      block.position.y += 0.3 * abs(sin(p * TAU * 2 - 1.2)) * e;
      beach.rotation.z -= 0.5 * sway;
      block.rotation.z -= 0.5 * sway;
      whole.rotation.z = -0.05 * sway;
      thump(p);
    },
  ]);
}
