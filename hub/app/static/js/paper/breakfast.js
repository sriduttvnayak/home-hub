import { TAU, C, swell, part, ease, group, smooth, oval, box, strip, starry, cut, face, hold, shows } from "../routine-paper.js";

const { PI, sin, cos, abs } = Math;

export default function breakfast() {
  const colors = [C.yellow, C.pink, C.green, C.orange, C.purple];
  const loopy = (i, x, y, z) => cut(oval(0.14, 0.12, 24), colors[i % 5], z, { x, y, turn: i, holes: [oval(0.055, 0.045, 14)] });
  const cereal = [[-0.68, 0.36], [-0.36, 0.2], [-0.12, 0.44], [0.1, 0.18], [0.42, 0.24], [0.7, 0.34], [-0.62, 0.2], [0.2, 0.42], [-0.14, 0.25]].map(([x, y], i) => loopy(i, x, y, 0.02 + (i % 3) * 0.04));
  const berry = (x, y, turn) => group([
    cut(smooth([[0, 0.14], [0.17, 0.12], [0.2, -0.02], [0.08, -0.2], [0, -0.25], [-0.08, -0.2], [-0.2, -0.02], [-0.17, 0.12]]), C.red, 0), cut(starry(0.17, 6, 0.4), C.green, 0.045, { y: 0.13, scale: [1, 0.6] }),
    ...[[-0.08, 0], [0.08, 0.01], [0, -0.1]].map(([a, b]) => cut(oval(0.018, 0.026, 10), "#ffe9a8", 0.045, { x: a, y: b })),
  ], { pos: [x, y, 0.14], rot: [0, 0, turn] });
  const bite = loopy(1, 0, 0.02, 0.09);
  const spoon = group([cut(strip([[0.2, 0], [1.15, 0]], 0.1, 0.17), C.pink, 0), cut(oval(0.27, 0.19), "#f3f1fb", 0.045), cut(oval(0.2, 0.125), "#d9d8ec", 0.07), bite]);
  const berries = [berry(-0.44, 0.5, 0.3), berry(0.42, 0.5, -0.35)];
  const lip = (r, h) => [...Array(25)].map((_, i) => { const a = PI + (i / 24) * PI; return [cos(a) * r, 0.3 + sin(a) * h]; }); // the near edge, curving toward us
  const bowl = group([
    cut(oval(1.06, 0.33), "#2f93d4", -0.05, { y: 0.3 }), cut(oval(0.95, 0.26), C.white, 0, { y: 0.29 }), ...cereal, ...berries,
    cut(box(0.86, 0.2, 0.07), "#2f93d4", 0.16, { y: -0.86 }),
    cut([...lip(1.06, 0.2), [1.0, 0], [0.9, -0.3], [0.7, -0.6], [0.44, -0.8], [-0.44, -0.8], [-0.7, -0.6], [-0.9, -0.3], [-1.0, 0]], C.sky, 0.22),
    cut([...lip(1.06, 0.2), ...lip(1.05, 0.31).reverse()], "#c9ecff", 0.265), face(0, -0.3, 0.27, 1.2),
  ]);
  spoon.position.set(0.48, 0.42, 0.19);
  spoon.rotation.z = 0.62;
  bite.visible = false;
  const whole = group([bowl, spoon]);
  const wobble = (p, size = 0.04) => cereal.forEach((c, i) => { c.position.y += size * sin(p * TAU * 3 + i) * swell(p); });
  return shows(whole, [
    (p) => { // the spoon dips in and lifts out one loop
      const up = ease(swell(part(p, 0.25, 1))), dip = swell(part(p, 0, 0.3));
      spoon.position.set(0.48 - 0.22 * up, 0.42 - 0.14 * dip + 0.5 * up, 0.19 + 0.2 * up);
      spoon.rotation.z = 0.62 - 0.35 * up + 0.08 * sin(p * TAU * 2);
      bite.visible = p > 0.2 && p < 0.9;
      wobble(p);
      bowl.rotation.z = 0.04 * sin(p * TAU * 2) * swell(p);
    },
    (p) => { // it stirs, and the loops swim round
      const e = swell(p), a = TAU * 3 * ease(p);
      spoon.position.x += 0.3 * (cos(a) - 1) * e;
      spoon.position.y += 0.08 * sin(a) * e;
      spoon.rotation.z += 0.18 * sin(a) * e;
      cereal.forEach((c, i) => { c.position.x += 0.11 * cos(a + i) * e; c.position.y += 0.05 * sin(a + i) * e; });
      bowl.rotation.z = 0.05 * sin(a) * e;
    },
    (p) => { // the loops pop up like popcorn
      cereal.forEach((c, i) => {
        const order = (i * 4) % 9, q = part(p, 0.06 + order * 0.055, 0.44 + order * 0.055);
        c.position.y += (0.6 + 0.08 * (i % 4)) * swell(q);
        c.rotation.z += TAU * ease(q);
      });
      bowl.scale.y = 1 - 0.04 * abs(sin(p * TAU * 3)) * swell(p);
    },
    (p) => { // the strawberries take turns to somersault
      berries.forEach((b, i) => {
        const q = part(p, 0.06 + i * 0.3, 0.56 + i * 0.3);
        b.position.y += 0.75 * swell(q);
        b.rotation.z += (i ? -TAU : TAU) * ease(q);
      });
      wobble(p, 0.03);
    },
    (p) => { // the bowl does a happy dance
      const e = swell(p), sway = sin(p * TAU * 2) * e;
      whole.rotation.z = 0.17 * sway;
      whole.position.set(0.16 * sway, 0.24 * abs(sin(p * TAU * 2)) * e, 0);
      spoon.rotation.z += 0.2 * sin(p * TAU * 4) * e;
      wobble(p, 0.05);
    },
    (p) => { // the spoon flies a loop-the-loop with its bite
      const a = TAU * ease(part(p, 0.12, 0.92)), up = hold(p, 0, 0.15, 0.85, 1);
      spoon.position.x -= 0.35 * sin(a) + 0.3 * up;
      spoon.position.y += 0.32 * (1 - cos(a)) - 0.08 * swell(part(p, 0, 0.16));
      spoon.position.z += 0.16 * up;
      spoon.rotation.z -= 0.3 * sin(a) + 0.15 * up;
      spoon.scale.setScalar(1 - 0.15 * up);
      bite.visible = p > 0.1 && p < 0.9;
      wobble(p);
    },
  ]);
}
