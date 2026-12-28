import { C, swell, part, ease, group, smooth, flip, mirror, oval, cut, star, bow, face, TAU, hold, shows } from "../routine-paper.js";

const { PI, sin, cos, abs, max, min } = Math;

export default function combHair() {
  const dark = "#4b2b21", mid = "#6d4232", light = "#83533f", side = (points, s) => (s < 0 ? flip(points) : points);
  // Bed hair: a jagged burst behind the head, and a ragged fringe
  const spikes = [...Array(23)].map((_, i) => { const a = ((-28 + (236 * i) / 22) * PI) / 180 + 0.05 * sin(i * 5), r = i % 2 ? 1.2 + 0.12 * sin(i * 2.3) : 0.84; return [cos(a) * r, 0.1 + sin(a) * r]; });
  const wild = group([cut([...spikes, [-0.82, -0.5], [-1.04, -0.74], [-0.6, -0.72], [0.6, -0.72], [1.04, -0.74], [0.82, -0.5]], dark, -0.16)]);
  const jagged = cut([[-0.8, -0.3], [-0.84, 0.2], [-0.6, 0.68], [-0.2, 0.9], [0.25, 0.9], [0.62, 0.66], [0.84, 0.2], [0.8, -0.3], [0.62, 0.1], [0.5, 0.22], [0.4, 0.02], [0.24, 0.34], [0.04, 0.08], [-0.08, 0.38], [-0.3, 0.1], [-0.4, 0.34], [-0.58, 0.04], [-0.64, 0.12]], mid, 0.13);
  const bob = cut(smooth(mirror([[0, 0.94], [0.5, 0.82], [0.82, 0.4], [0.86, -0.2], [1, -0.72], [0.5, -0.68]])), dark, -0.1);
  // Combed: parted in the middle, with a ponytail and a bow each side
  const round = cut(oval(0.86, 0.82), dark, -0.1, { y: 0.1 });
  const half = (s) => cut(smooth(side([[0.02, 0.9], [0.5, 0.78], [0.82, 0.32], [0.8, -0.16], [0.66, 0.08], [0.4, 0.34], [0.06, 0.52]], s)), s < 0 ? mid : light, s < 0 ? 0.13 : 0.17);
  const parted = group([half(-1), half(1)]);
  const tails = [-1, 1].map((s) => group([
    cut(smooth(side([[-0.04, 0.02], [0.2, 0.2], [0.5, 0.02], [0.56, -0.5], [0.62, -1.02], [0.3, -0.82], [0.12, -0.42]], s)), mid, 0.02),
    cut(smooth(side([[0.12, 0.02], [0.3, 0.06], [0.4, -0.3], [0.42, -0.72], [0.26, -0.46]], s)), light, 0.08), bow(1, C.pink, 0, 0, 0.2, s * -0.3),
  ], { pos: [s * 0.74, 0.42, 0] }));
  const head = group([wild, bob, round, ...tails, cut(oval(0.7, 0.64), "#f2b78f", 0, { y: -0.14 }), jagged, parted, face(0, -0.16, 0.06, 1.05)]);
  const teeth = [...Array(6)].flatMap((_, i) => [[-0.02, 0.44 - i * 0.145], [-0.27, 0.42 - i * 0.145], [-0.27, 0.36 - i * 0.145], [-0.02, 0.34 - i * 0.145]]);
  const comb = group([cut([[0.22, 0.52], [0.02, 0.52], ...teeth, [0, -0.45], [0.05, -0.95], [0.27, -0.95], [0.26, -0.4]], C.purple), star(0.1, C.yellow, 0.05, { x: 0.16, y: -0.76 })]);
  const shine = [[-0.95, 0.75, 0.17], [0.55, 0.95, 0.14], [-0.1, 1.08, 0.12], [-1.15, -0.1, 0.13]].map(([x, y, r]) => star(r, "#fff0a0", 0.3, { x, y }));
  shine.forEach((s) => { s.visible = false; });
  comb.position.set(1.36, 0.04, 0.1);
  comb.rotation.z = -0.14;
  const sparkle = (p) => shine.forEach((s, i) => { const t = part(p, 0.66 + i * 0.05, 0.84 + i * 0.05); s.visible = t > 0 && t < 1; s.scale.setScalar(max(0.001, swell(t))); s.rotation.z = t * 2; });
  /** Strokes down the hair on the right, lifting the comb away before the next one. */
  const strokes = (p, count, from, to, long = 0.75) => {
    const near = ease(part(p, from - 0.1, from + 0.02)) * (1 - ease(part(p, to - 0.02, to + 0.12))), stroke = (part(p, from, to) * count) % 1;
    const down = ease(min(1, stroke / 0.68)) * (1 - ease(part(stroke, 0.68, 1))), away = swell(part(stroke, 0.66, 1));
    comb.position.set(1.36 - near * (0.46 - 0.3 * away), 0.04 + near * (0.42 - long * down), 0.1 + 0.3 * near);
    comb.rotation.z = -0.14 + near * (0.14 - 0.12 * down);
    head.rotation.set(0, 0.16 * near, -0.07 * near * down);
  };
  const whole = group([head, comb, ...shine], { pos: [-0.18, 0, 0], scale: 0.98 });
  return shows(whole, [
    (p) => { // three long strokes down the hair, then it sparkles
      strokes(p, 3, 0.14, 0.72);
      sparkle(p);
    },
    (p) => { // many quick little strokes
      strokes(p, 6, 0.14, 0.7, 0.4);
      head.position.y = 0.03 * sin(p * TAU * 6) * swell(p);
      sparkle(p);
    },
    (p) => { // the comb slides over the top of the head and back, twice
      const near = hold(p, 0.02, 0.14, 0.7, 0.86), a = PI * 0.8 * sin(part(p, 0.12, 0.72) * TAU) ** 2;
      comb.position.x += (cos(a) * 0.95 - 1.36) * near;
      comb.position.y += (sin(a) * 0.95 + 0.06) * near;
      comb.position.z += 0.3 * near;
      comb.rotation.z += (a + 0.14) * near;
      head.rotation.z = 0.08 * sin(a) * near;
      sparkle(p);
    },
    (p) => { // two strokes, then the head shakes its hair out
      strokes(p, 2, 0.12, 0.46);
      const shake = part(p, 0.56, 0.96);
      head.rotation.z += 0.2 * sin(shake * TAU * 3) * swell(shake);
      head.rotation.y += 0.3 * sin(shake * TAU * 3) * swell(shake);
      sparkle(p);
    },
    (p) => { // the comb somersaults through the air first
      const q = part(p, 0.03, 0.34);
      strokes(p, 2, 0.4, 0.72);
      comb.position.x -= 0.3 * swell(q);
      comb.position.y += 0.4 * swell(q);
      comb.position.z += 0.3 * swell(q);
      comb.rotation.z += TAU * ease(q);
      head.rotation.z += 0.08 * swell(q);
      sparkle(p);
    },
    (p) => { // the head bops along while it is combed
      strokes(p, 4, 0.14, 0.72, 0.55);
      const e = swell(p);
      head.position.y = 0.22 * abs(sin(p * TAU * 2)) * e;
      head.rotation.z = 0.14 * sin(p * TAU * 2) * e;
      sparkle(p);
    },
  ], (p, done, justDone) => {
    // Finishing the step combs the tufts flat and ties two ponytails; the comb is put away and they stay
    const now = !done ? 0 : justDone && p > 0 ? p : 1, tied = part(now, 0.58, 0.76), stowed = ease(part(now, 0.78, 0.92));
    comb.visible = stowed < 1;
    comb.scale.setScalar(max(0.001, 1 - stowed));
    whole.position.x += 0.18 * stowed;
    const messy = 1 - part(now, 0.16, 0.56), neat = tied > 0;
    wild.visible = messy > 0;
    wild.scale.setScalar(0.72 + 0.28 * messy);
    bob.visible = jagged.visible = !neat;
    round.visible = parted.visible = neat;
    tails.forEach((t, i) => {
      t.visible = neat;
      t.scale.setScalar(max(0.001, ease(tied) * (1 + 0.25 * sin(tied * PI))));
      t.rotation.z = (i ? 1 : -1) * 0.35 * sin(part(now, 0.7, 1) * PI * 3) * (1 - part(now, 0.7, 1)); // a little bounce
    });
  });
}
