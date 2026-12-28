import { TAU, C, swell, part, ease, group, smooth, box, arc, strip, curve, cut, star, hold, shows } from "../routine-paper.js";

const { PI, sin, cos, max } = Math;

export default function story() {
  /** Half of the open book, its top and bottom edges bowed like real pages. */
  const page = (s, w, h) => [...[...Array(13)].map((_, i) => [s * (i / 12) * w, h + 0.09 * sin((i / 12) * PI)]), ...[...Array(13)].map((_, i) => [s * (1 - i / 12) * w, -h + 0.09 * sin((i / 12) * PI)])];
  const turning = [0, 1].map(() => group([cut(page(1, 1.0, 0.6), C.cream), cut(strip([[0.25, 0.25], [0.8, 0.25]], 0.05), "#d9c7a5", 0.037), cut(strip([[0.25, 0.05], [0.8, 0.05]], 0.05), "#d9c7a5", 0.037)], { pos: [0, 0, 0.12] }));
  const line = (x0, x1, y) => cut(strip([[x0, y], [x1, y]], 0.06), "#c3b1ee", 0.14);
  const cloud = (x) => cut(smooth([[-0.16, -0.05], [-0.14, 0.06], [-0.04, 0.1], [0.06, 0.13], [0.15, 0.05], [0.16, -0.05], [0, -0.07]]), "#cbeaff", 0.1, { x, y: -0.02 });
  const half = (s) => [cut(box(1.17, 1.5, 0.1), C.pink, -0.06, { x: s * 0.585 }), cut(page(s, 1.08, 0.64), "#e8def5", 0), cut(page(s, 1.04, 0.62), C.white, 0.05)];
  const rainbow = group([
    ...[[0.3, 0.4, C.red], [0.2, 0.3, C.yellow], [0.1, 0.2, C.sky]].map(([r0, r1, color], i) => cut(arc(r0, r1, 0, PI), color, i * 0.02)), cloud(-0.32), cloud(0.34),
  ], { pos: [-0.54, -0.08, 0.1] });
  const hero = star(0.18, C.yellow, 0.1, { x: 0.54, y: -0.3 });
  const left = group([...half(-1), rainbow, line(-0.82, -0.26, -0.34)]), right = group([...half(1), line(0.22, 0.86, 0.4), line(0.22, 0.86, 0.2), line(0.22, 0.7, 0), hero]);
  const book = group([
    cut(box(0.16, 1.54, 0.05), "#e0448a", -0.02), left, right,
    cut(strip(curve([[0.02, 0.62], [0, 0], [0.02, -0.62], [0.12, -0.98]]), 0.09), C.purple, 0.1), ...turning,
  ], { rot: [-0.2, 0, 0] });
  const magic = [[C.yellow, -0.5], [C.pink, 0], [C.sky, 0.5], [C.green, -0.2], [C.yellow, 0.3]].map(([c, x]) => { const s = star(0.2, c); s.userData.x = x; return s; });
  [...turning, ...magic].forEach((n) => { n.visible = false; });
  const turn = (page, q) => { // 0 lies on the right, 1 on the left
    page.visible = q > 0 && q < 1;
    page.rotation.y = -PI * q;
    page.position.z = 0.16 + 0.05 * q;
  };
  /** Stars drift out of the story. */
  const drift = (p, high = 1) => magic.forEach((s, i) => {
    const q = part(p, 0.1 + i * 0.1, 0.55 + i * 0.1);
    s.visible = q > 0 && q < 1;
    s.position.set(s.userData.x * (0.6 + q), 0.1 + q * high, 0.32);
    s.scale.setScalar(max(0.001, swell(q)));
    s.rotation.z = q * TAU * 0.5;
  });
  const fold = (angle) => { left.rotation.y = angle; right.rotation.y = -angle; };
  return shows(group([book, ...magic], { scale: 1.12 }), [
    (p) => { // two pages turn, and stars drift out of the story
      turning.forEach((t, i) => turn(t, ease(part(p, 0.05 + i * 0.3, 0.55 + i * 0.3))));
      book.position.y = 0.07 * swell(p);
      drift(p);
    },
    (p) => { // two pages turn on, and then back again
      turning.forEach((t, i) => turn(t, hold(p, 0.05 + i * 0.12, 0.35 + i * 0.12, 0.6 - i * 0.12, 0.92 - i * 0.12)));
      book.rotation.z = 0.05 * sin(p * TAU) * swell(p);
    },
    (p) => { // the book closes, and bursts open with stars
      const shut = hold(p, 0.03, 0.25, 0.36, 0.5);
      fold(1.35 * shut);
      book.position.y = 0.16 * swell(part(p, 0.36, 0.7));
      drift(part(p, 0.32, 1));
    },
    (p) => { // it flies, flapping its covers
      const e = swell(p);
      fold(0.75 * sin(part(p, 0.04, 0.96) * PI * 4) ** 2);
      book.position.y = 0.26 * e;
      book.rotation.z = 0.1 * sin(p * TAU) * e;
    },
    (p) => { // the rainbow grows out of its page
      const up = hold(p, 0.05, 0.35, 0.62, 0.92);
      rainbow.scale.set(1 + 1.4 * up, 1 + 1.4 * up, 1);
      rainbow.position.x += 0.5 * up;
      rainbow.position.y += 0.25 * up;
      rainbow.position.z += 0.2 * up;
      rainbow.rotation.z = 0.06 * sin(p * TAU * 3) * up;
      drift(p, 1.2);
    },
    (p) => { // the star on the page flies a round over the book
      const a = TAU * ease(part(p, 0.05, 0.95)), e = swell(p);
      hero.position.x += 0.62 * (cos(a) - 1);
      hero.position.y += 0.6 * sin(a) + 0.35 * e;
      hero.position.z += 0.25 * e;
      hero.rotation.z = a * 2;
      hero.scale.multiplyScalar(1 + 0.9 * e);
      book.rotation.z = 0.05 * sin(a) * e;
    },
  ]);
}
