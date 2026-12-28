import { TAU, C, swell, part, ease, group, smooth, mirror, oval, box, strip, starry, cut, eye, cheek, mouth } from "../routine-paper.js";

const { PI, sin, cos, abs, max, min } = Math;

export default function sunscreen() {
  // A squeezy tube standing on its cap, pressed flat at the top
  const tube = group([
    cut(smooth(mirror([[0, 0.72], [0.5, 0.72], [0.47, 0.2], [0.4, -0.3], [0.27, -0.64], [0, -0.66]])), C.sky, 0), cut(box(1.08, 0.17, 0.04), C.white, 0.05, { y: 0.72 }),
    cut(box(0.62, 0.34, 0.07), C.white, 0.05, { y: -0.78 }), ...[-0.15, 0, 0.15].map((x) => cut(strip([[x, -0.7], [x, -0.86]], 0.035), "#cfd6ea", 0.095)),
    cut(starry(0.29, 9, 0.68), C.white, 0.05, { y: 0.02 }), cut(oval(0.15), C.yellow, 0.1, { y: 0.02 }), cut(strip([[-0.34, 0.5], [-0.3, 0.1]], 0.06), "#a5e0ff", 0.05),
  ]);
  const brow = (s) => cut(strip([[s * -0.1, -0.05], [s * 0.1, 0.05]], 0.055), C.ink, 0.14, { x: s * 0.18, y: 0.22 });
  const cheeks = (color) => [-1, 1].map((s) => cheek(s * 0.32, -0.08, 0.14, 0.85, color));
  const grumpy = group([brow(-1), brow(1), ...cheeks(C.red), mouth(0, -0.2, 0.14, 1, false)]);
  const happy = group([...cheeks("#ff8f6b"), mouth(0, -0.13, 0.14, 1.25)]);
  const sun = group([
    cut(starry(0.76, 11, 0.7), C.orange, 0), cut(starry(0.64, 11, 0.76, PI / 2 + PI / 11), "#ffb84d", 0.045), cut(oval(0.48), C.yellow, 0.09), eye(-0.17, 0.05, 0.14, 0.95), eye(0.17, 0.05, 0.14, 0.95), grumpy, happy,
  ]);
  const beams = [...Array(10)].map((_, i) => cut(strip([[0, 0], [0.13, 0]], 0.09, 0.06), i % 2 ? C.red : C.yellow, 0, { turn: (i / 10) * TAU + TAU / 20 }));
  const blobs = [0.12, 0.09, 0.11].map((r) => cut(oval(r, r * 0.9, 20), C.white));
  return {
    group: group([tube, sun, ...beams, ...blobs]),
    tick(p, done = false, justDone = false) { // the sun fumes and shoots rays; the tube tips over and squirts cream until it backs off
      happy.visible = done && !(justDone && p > 0 && p < 0.66); // the cream wins it over, and it smiles for the rest of the day
      grumpy.visible = !happy.visible;
      const fume = swell(part(p, 0, 0.5)), aim = ease(part(p, 0.32, 0.46)) * (1 - ease(part(p, 0.8, 0.95))), back = ease(part(p, 0.58, 0.68)) * (1 - ease(part(p, 0.82, 0.97)));
      const grow = 1 + 0.1 * fume - 0.2 * back;
      sun.scale.setScalar(grow);
      sun.position.set(0.66 + 0.1 * back, 0.3 + 0.05 * back, 0);
      sun.rotation.z = 0.07 * sin(p * TAU * 8) * fume - 0.15 * back;
      beams.forEach((b, i) => {
        const a = (i / 10) * TAU + TAU / 20, q = (p * 5) % 1, out = min(1, q / 0.65), again = part(q, 0.65, 1);
        const size = (again ? again : 1 - out * out) * (1 - 0.95 * back), r = (again ? 0.7 + 0.1 * again : 0.8 + 0.36 * out) * grow;
        b.scale.setScalar(max(0.001, size));
        b.position.set(sun.position.x + cos(a) * r, sun.position.y + sin(a) * r, 0);
      });
      const squeeze = abs(sin(part(p, 0.46, 0.78) * PI * 3));
      tube.position.set(-0.74 + 0.04 * aim, -0.05 + 0.02 * aim, 0.1 + 0.15 * aim);
      tube.rotation.z = 1.95 * aim;
      tube.scale.x = 1 - 0.12 * squeeze;
      blobs.forEach((b, i) => {
        const q = part(p, 0.48 + i * 0.09, 0.6 + i * 0.09);
        b.visible = q > 0 && q < 1;
        b.position.set(0.12 + 0.34 * q, 0.26 + 0.02 * q + 0.12 * swell(q), 0.3);
        b.scale.setScalar(1 + 0.5 * part(q, 0.75, 1));
      });
    },
  };
}
