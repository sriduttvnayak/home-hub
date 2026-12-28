import { TAU, C, swell, group, smooth, flip, mirror, oval, box, strip, cut, star, bow } from "../routine-paper.js";

const { sin, cos, abs } = Math;

export default function pajamas() {
  const deep = "#3f58d6", side = (points, s) => (s < 0 ? flip(points) : points);
  const top = group([
    ...[-1, 1].flatMap((s) => [
      cut(side([[0.24, 0.42], [0.5, 0.36], [0.94, -0.06], [0.72, -0.32], [0.3, 0.0]], s), deep, -0.04), cut(box(0.38, 0.14, 0.05), C.cream, 0.01, { x: s * 0.82, y: -0.17, turn: s * 0.86 }),
      cut(side([[0.0, 0.2], [0.12, 0.46], [0.26, 0.44], [0.3, 0.24], [0.16, 0.26]], s), C.cream, 0.05),
    ]),
    cut(smooth(mirror([[0, 0.3], [0.16, 0.44], [0.4, 0.38], [0.43, 0.0], [0.46, -0.4], [0, -0.42]])), C.blue, 0), cut(strip([[0, 0.18], [0, -0.38]], 0.05), deep, 0.04),
    ...[0.08, -0.11, -0.3].map((y) => cut(oval(0.05), C.white, 0.08, { y })), ...[[-0.24, -0.04, 0.13], [0.24, -0.24, 0.12], [0.25, 0.08, 0.09], [-0.22, -0.28, 0.08]].map(([x, y, r]) => star(r, C.yellow, 0.045, { x, y })),
  ], { pos: [0, 0.52, 0.1] });
  const pants = group([
    cut([[-0.42, 0.3], [0.42, 0.3], [0.48, -0.6], [0.08, -0.6], [0, -0.06], [-0.08, -0.6], [-0.48, -0.6]], C.blue, 0), ...[-0.28, 0.28].map((x) => cut(box(0.46, 0.15, 0.05), C.cream, 0.045, { x, y: -0.6 })),
    cut(box(0.9, 0.14, 0.05), C.cream, 0.045, { y: 0.24 }), bow(0.62, C.yellow, 0, 0.22, 0.1, 0, "#ffb52e"), ...[[-0.25, -0.12, 0.13], [0.26, -0.3, 0.12], [0.24, 0.02, 0.08], [-0.28, -0.4, 0.08]].map(([x, y, r]) => star(r, C.yellow, 0.045, { x, y })),
  ], { pos: [0, -0.34, 0] });
  // A crescent: the outer edge one way round, the inner edge back
  const sweep = (r, from, to, x) => [...Array(25)].map((_, i) => { const a = from + ((to - from) * i) / 24; return [x + cos(a) * r, sin(a) * r]; });
  const moon = group([cut([...sweep(0.47, 0.75, TAU - 0.75, 0), ...sweep(0.38, TAU - 1.0, 1.0, 0.139)], C.yellow), cut(oval(0.05), "#ffbf1f", 0.045, { x: -0.34, y: 0.02 }), cut(oval(0.035), "#ffbf1f", 0.045, { x: -0.26, y: -0.22 })], { pos: [1.24, 0.66, -0.1] });
  const twinkles = [[-1.2, 0.86, 0.21], [-1.08, -0.4, 0.15], [1.12, -0.35, 0.18]].map(([x, y, r]) => star(r, "#ffe680", -0.1, { x, y }));
  return {
    group: group([top, pants, moon, ...twinkles]),
    tick(p) {
      const e = swell(p), sway = sin(p * TAU * 2) * e;
      top.rotation.set(0, 0.5 * sway, 0.1 * sway);
      top.position.y = 0.52 + 0.14 * abs(sin(p * TAU * 2)) * e;
      pants.rotation.set(0, -0.4 * sway, -0.09 * sway);
      moon.rotation.z = -0.3 + 0.5 * sway;
      twinkles.forEach((s, i) => { s.scale.setScalar(1 + 0.5 * sin(p * TAU * 3 + i * 2) * e); s.rotation.z = p * TAU * 0.4; });
    },
  };
}
