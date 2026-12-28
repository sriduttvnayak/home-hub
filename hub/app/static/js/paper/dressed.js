import { TAU, C, swell, ease, group, smooth, flip, mirror, oval, box, cut, star, bow } from "../routine-paper.js";

const { sin, cos, abs, max } = Math;
const PLEATS = 9;

/** A school pinafore: pleated skirt with a striped hem, white blouse sleeves, round collar and a neck bow. */
export default function uniform() {
  const blue = "#4a63d8", deep = "#3347ad", side = (points, s) => (s < 0 ? flip(points) : points);
  /** A point on the skirt: `t` runs -1..1 across, `u` 0..1 from waist to hem. */
  const on = (t, u) => [t * (0.36 + 0.6 * u ** 0.85), 0.04 - 0.92 * u - 0.09 * u * (1 - t * t)];
  const band = (i, from, to) => { const t = [i, i + 1].map((k) => (k / PLEATS) * 2 - 1); return [on(t[0], from), on(t[1], from), on(t[1], (from + to) / 2), on(t[1], to), on(t[0], to), on(t[0], (from + to) / 2)]; };
  const skirt = [...Array(PLEATS)].flatMap((_, i) => { const z = i % 2 ? 0 : 0.05; return [cut(band(i, 0, 1), i % 2 ? deep : blue, z), cut(band(i, 0.78, 0.88), i % 2 ? "#d5dcf8" : C.white, z + 0.037)]; });
  const outfit = group([
    ...skirt,
    ...[-1, 1].flatMap((s) => [
      cut(smooth(side([[0.2, 0.74], [0.5, 0.76], [0.76, 0.56], [0.74, 0.34], [0.5, 0.3], [0.3, 0.4]], s)), C.white, -0.02),
      cut(box(0.32, 0.09, 0.04), blue, 0.03, { x: s * 0.62, y: 0.33, turn: s * 0.28 }),
      cut(smooth(side([[0.0, 0.62], [0.16, 0.78], [0.34, 0.74], [0.36, 0.56], [0.18, 0.46]], s)), C.white, 0.17), // collar
    ]),
    cut(smooth(mirror([[0, 0.66], [0.2, 0.76], [0.38, 0.72], [0.4, 0.4], [0.35, 0.02], [0, -0.02]])), blue, 0.1),
    cut(box(0.8, 0.12, 0.05), deep, 0.15, { y: 0.06 }), bow(0.72, C.red, 0, 0.53, 0.23, 0, "#ff8a94"),
    cut(oval(0.045), C.yellow, 0.15, { y: 0.3 }), cut(oval(0.045), C.yellow, 0.15, { y: 0.18 }),
  ], { scale: 1.15 });
  const sparkles = [...Array(5)].map((_, i) => star(0.17, "#fff0a0", 0.2, { x: cos(i * 1.26) * 1.3, y: sin(i * 2.4) * 0.6 }));
  return {
    group: group([outfit, ...sparkles]),
    tick(p) { // a paper doll's dress, swishing from side to side
      const e = swell(p), sway = sin(p * TAU * 2) * e;
      outfit.rotation.set(0, 0.75 * sway, -0.1 * sway);
      outfit.scale.set(1.15 + 0.08 * e, 1.15 - 0.03 * e, 1.15);
      outfit.position.y = 0.16 * abs(sin(ease(p) * TAU * 2)) * e;
      sparkles.forEach((s, i) => { s.scale.setScalar(max(0.001, abs(sin(p * TAU * 1.5 + i)) * e)); s.rotation.z = p * 4; });
    },
  };
}
