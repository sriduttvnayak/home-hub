import { TAU, C, swell, part, ease, group, smooth, oval, box, arc, strip, curve, cut, face, hold, shows } from "../routine-paper.js";

const { PI, sin, cos, abs } = Math;
const NOODLE = "#ffd27a", DARKER = "#f0ad45", LIGHTER = "#ffe7ad";

export default function dinner() {
  const wavy = (r, bumps, depth) => smooth([...Array(bumps * 2)].map((_, i) => { const a = (i / (bumps * 2)) * TAU, d = r * (i % 2 ? 1 - depth : 1); return [cos(a) * d, sin(a) * d]; }), 6);
  const strand = (r, from, long, color, z) => cut(strip(arc(r, r, from, from + long, 20).slice(0, 21), 0.075), color, z);
  const noodles = group([
    cut(wavy(0.68, 11, 0.09), NOODLE, 0),
    ...[0, 1, 2].flatMap((k) => [strand(0.59, k * 2.09, 1.35, DARKER, 0.045), strand(0.49, k * 2.09 + 0.9, 1.4, LIGHTER, 0.045)]),
  ], { pos: [0, -0.1, 0.05] });
  const sauce = group([cut(wavy(0.44, 7, 0.12), C.red, 0, { scale: [1.05, 0.92] }), face(0, 0.02, 0.05, 0.78)], { pos: [0, -0.1, 0.16] });
  const broccoli = group([
    cut(smooth([[-0.07, 0.02], [0.07, 0.02], [0.09, -0.24], [0, -0.28], [-0.09, -0.24]]), "#a9e08a", 0),
    ...[[-0.15, 0.04, 0.13], [0.15, 0.04, 0.13], [0, 0.14, 0.16]].map(([x, y, r], i) => cut(oval(r, r, 26), i === 2 ? C.green : "#3fae63", 0.045 + (i === 2 ? 0.045 : 0), { x, y })),
  ], { pos: [-0.5, 0.55, 0.14], rot: [0, 0, 0.45] });
  const carrot = (x, y) => group([cut(oval(0.16, 0.16, 28), C.orange, 0), cut(oval(0.08, 0.08, 20), "#ffc07a", 0.045)], { pos: [x, y, 0.14] });
  const carrots = [carrot(0.3, 0.68), carrot(0.58, 0.44)], veg = [broccoli, ...carrots];
  const slurp = cut(strip(curve([[0, 0], [0.06, -0.2], [-0.05, -0.42], [0.05, -0.62], [0, -0.8]]), 0.07), LIGHTER, 0.24, { y: -0.2 });
  const plate = group([cut(oval(1.08, 1.08, 64), C.pink, -0.05), cut(oval(0.95, 0.95, 60), C.white, 0), noodles, sauce, ...veg, slurp], { pos: [-0.32, 0, 0] });

  const twirl = group([cut(wavy(0.22, 6, 0.12), NOODLE, 0.05), cut(strip(arc(0.13, 0.13, 0.4, 3.4, 16).slice(0, 17), 0.05), DARKER, 0.095), cut(strip(curve([[0.1, 0.12], [0.18, 0.28], [0.1, 0.42]]), 0.06), LIGHTER, 0.04)]);
  const fork = group([
    ...[-0.13, 0, 0.13].map((x) => cut(box(0.075, 0.46, 0.035), "#eceaf8", 0, { x, y: 0.78 })), cut(smooth([[0.17, 0.62], [0.16, 0.42], [0.06, 0.28], [-0.06, 0.28], [-0.16, 0.42], [-0.17, 0.62]]), "#eceaf8", 0.004),
    cut(strip([[0, 0.34], [0, -0.1]], 0.1), "#eceaf8", 0.002), cut(strip([[0, -0.08], [0, -0.82]], 0.16, 0.24), C.purple, 0.045),
  ], { pos: [1.18, 0, 0.05] });
  const bite = group([twirl], { pos: [0, 0.86, 0.04] });
  fork.add(bite);
  bite.visible = slurp.visible = false;
  const whole = group([plate, fork]);
  const nod = (p, size = 0.05) => { sauce.rotation.z += size * sin(p * TAU * 2) * swell(p); };

  return shows(whole, [
    (p) => { // the fork twirls up a bite and lifts it high
      const over = hold(p, 0, 0.24, 0.8, 1), up = hold(p, 0.42, 0.6, 0.72, 0.86), spin = hold(p, 0.2, 0.26, 0.42, 0.5);
      fork.position.x -= 0.95 * over;
      fork.position.y += -0.32 * over + 0.75 * up;
      fork.position.z += 0.27 * over;
      fork.rotation.z = 0.95 * over - 0.5 * up + 0.13 * sin(p * TAU * 7) * spin;
      noodles.rotation.z -= TAU * 0.33 * hold(p, 0.2, 0.44, 0.6, 0.95);
      bite.visible = p > 0.4 && p < 0.88;
      bite.scale.setScalar(Math.max(0.01, hold(p, 0.38, 0.46, 0.78, 0.88)));
      nod(p);
    },
    (p) => { // the spaghetti whirls round like a merry-go-round
      const a = TAU * 2 * ease(p), e = swell(p);
      noodles.rotation.z += a;
      noodles.scale.setScalar(1 + 0.06 * e);
      sauce.rotation.z -= 0.18 * sin(a) * e;
      sauce.position.y += 0.05 * abs(sin(a)) * e;
      veg.forEach((v, i) => { v.rotation.z += 0.3 * sin(a + i) * e; });
      fork.rotation.z = 0.1 * sin(a) * e;
    },
    (p) => { // the vegetables jump and somersault, one after another
      veg.forEach((v, i) => {
        const q = part(p, 0.05 + i * 0.19, 0.5 + i * 0.19);
        v.position.y += 0.7 * swell(q);
        v.position.z += 0.1 * swell(q);
        v.rotation.z += (i % 2 ? -TAU : TAU) * ease(q);
      });
      sauce.position.y += 0.04 * sin(p * TAU * 2) * swell(p);
    },
    (p) => { // one long noodle gets slurped up
      const out = ease(part(p, 0.05, 0.3)) * (1 - ease(part(p, 0.4, 0.85))), puff = swell(part(p, 0.4, 0.95));
      slurp.visible = out > 0.01;
      slurp.scale.y = Math.max(0.01, out);
      slurp.rotation.z = 0.35 * sin(p * TAU * 5) * out;
      sauce.scale.set(1 + 0.14 * puff, 1 + 0.08 * puff, 1);
      sauce.position.y += 0.05 * puff;
      noodles.rotation.z += 0.12 * sin(p * TAU * 2) * swell(p);
    },
    (p) => { // the vegetables parade once round the plate
      const a = TAU * ease(p), e = swell(p);
      veg.forEach((v, i) => {
        const x = v.position.x, y = v.position.y;
        v.position.x = x * cos(a) + y * sin(a);
        v.position.y = y * cos(a) - x * sin(a) + 0.05 * abs(sin(p * TAU * 5 + i)) * e;
        v.position.z += 0.12 * e;
      });
      nod(p, 0.12);
    },
    (p) => { // plate and fork dance together
      const e = swell(p), beat = sin(p * TAU * 2);
      plate.rotation.z = 0.28 * beat * e;
      plate.position.x += 0.12 * beat * e;
      fork.position.y += 0.3 * abs(sin(p * TAU * 2 + PI / 2)) * e;
      fork.rotation.z = -0.3 * beat * e;
      sauce.rotation.z -= 0.2 * beat * e;
    },
  ]);
}
