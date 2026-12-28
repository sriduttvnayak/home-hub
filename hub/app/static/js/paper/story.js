import { TAU, C, swell, part, ease, group, smooth, box, arc, strip, curve, cut, star } from "../routine-paper.js";

const { PI, sin, max } = Math;

export default function story() {
  /** Half of the open book, its top and bottom edges bowed like real pages. */
  const page = (s, w, h) => [...[...Array(13)].map((_, i) => [s * (i / 12) * w, h + 0.09 * sin((i / 12) * PI)]), ...[...Array(13)].map((_, i) => [s * (1 - i / 12) * w, -h + 0.09 * sin((i / 12) * PI)])];
  const turning = [0, 1].map(() => group([cut(page(1, 1.0, 0.6), C.cream), cut(strip([[0.25, 0.25], [0.8, 0.25]], 0.05), "#d9c7a5", 0.037), cut(strip([[0.25, 0.05], [0.8, 0.05]], 0.05), "#d9c7a5", 0.037)], { pos: [0, 0, 0.12] }));
  const line = (x0, x1, y) => cut(strip([[x0, y], [x1, y]], 0.06), "#c3b1ee", 0.14);
  const cloud = (x) => cut(smooth([[-0.16, -0.05], [-0.14, 0.06], [-0.04, 0.1], [0.06, 0.13], [0.15, 0.05], [0.16, -0.05], [0, -0.07]]), "#cbeaff", 0.2, { x, y: -0.1 });
  const book = group([
    cut(box(2.34, 1.5, 0.1), C.pink, -0.06), cut(box(0.16, 1.54, 0.05), "#e0448a", -0.02),
    ...[-1, 1].flatMap((s) => [cut(page(s, 1.08, 0.64), "#e8def5", 0), cut(page(s, 1.04, 0.62), C.white, 0.05)]),
    ...[[0.3, 0.4, C.red], [0.2, 0.3, C.yellow], [0.1, 0.2, C.sky]].map(([r0, r1, color], i) => cut(arc(r0, r1, 0, PI), color, 0.1 + i * 0.02, { x: -0.54, y: -0.08 })), cloud(-0.86), cloud(-0.2),
    line(-0.82, -0.26, -0.34), line(0.22, 0.86, 0.4), line(0.22, 0.86, 0.2), line(0.22, 0.7, 0), star(0.18, C.yellow, 0.1, { x: 0.54, y: -0.3 }),
    cut(strip(curve([[0.02, 0.62], [0, 0], [0.02, -0.62], [0.12, -0.98]]), 0.09), C.purple, 0.1), ...turning,
  ], { rot: [-0.2, 0, 0] });
  const magic = [[C.yellow, -0.5], [C.pink, 0], [C.sky, 0.5], [C.green, -0.2], [C.yellow, 0.3]].map(([c, x]) => { const s = star(0.2, c); s.userData.x = x; return s; });
  return {
    group: group([book, ...magic], { scale: 1.12 }),
    tick(p) { // two pages turn, and stars drift out of the story
      turning.forEach((t, i) => {
        const q = ease(part(p, 0.05 + i * 0.3, 0.55 + i * 0.3));
        t.visible = q > 0 && q < 1;
        t.rotation.y = -PI * q;
        t.position.z = 0.16 + 0.05 * q;
      });
      book.position.y = 0.07 * swell(p);
      magic.forEach((s, i) => {
        const q = part(p, 0.1 + i * 0.1, 0.55 + i * 0.1);
        s.visible = q > 0 && q < 1;
        s.position.set(s.userData.x * (0.6 + q), 0.1 + q * 1.0, 0.32);
        s.scale.setScalar(max(0.001, swell(q)));
        s.rotation.z = q * TAU * 0.5;
      });
    },
  };
}
