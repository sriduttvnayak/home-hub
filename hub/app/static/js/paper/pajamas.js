import { TAU, C, swell, group, smooth, flip, mirror, oval, box, strip, cut, star, bow, part, ease, hold, shows } from "../routine-paper.js";

const { PI, sin, cos, abs } = Math;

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
  moon.rotation.z = -0.3;
  const twinkle = (p) => twinkles.forEach((s, i) => { s.scale.setScalar(1 + 0.5 * sin(p * TAU * 3 + i * 2) * swell(p)); s.rotation.z = p * TAU; });
  return shows(group([top, pants, moon, ...twinkles]), [
    (p) => { // shirt and trousers wiggle against each other
      const e = swell(p), sway = sin(p * TAU * 2) * e;
      top.rotation.set(0, 0.5 * sway, 0.1 * sway);
      top.position.y += 0.14 * abs(sin(p * TAU * 2)) * e;
      pants.rotation.set(0, -0.4 * sway, -0.09 * sway);
      moon.rotation.z += 0.5 * sway;
      twinkle(p);
    },
    (p) => { // getting changed: the shirt lifts off and drops back on
      const up = hold(p, 0.04, 0.28, 0.46, 0.6), land = swell(part(p, 0.58, 0.8));
      top.position.y += 0.6 * up - 0.06 * land;
      top.rotation.z = 0.18 * sin(p * TAU * 3) * up;
      pants.rotation.z = -0.12 * sin(p * TAU * 3) * up;
      pants.scale.set(1 + 0.1 * land, 1 - 0.1 * land, 1);
      twinkle(p);
    },
    (p) => { // the moon sails over to the other side and back
      const a = PI * ease(swell(p)), lean = 0.1 * swell(p) * cos(a);
      moon.position.set(1.24 * cos(a), 0.66 + 0.5 * sin(a), -0.1);
      moon.rotation.z += 0.6 * sin(a);
      top.rotation.z = -lean;
      pants.rotation.z = -lean / 2;
      twinkle(p);
    },
    (p) => { // rocked slowly to sleep
      const turn = 0.2 * sin(p * TAU) * swell(p), breath = 1 + 0.05 * sin(p * TAU * 2) * swell(p);
      top.rotation.z = pants.rotation.z = turn;
      top.position.x = -0.52 * sin(turn);
      pants.position.x = 0.34 * sin(turn);
      top.scale.x = pants.scale.x = breath;
      moon.rotation.z -= 2 * turn;
      moon.position.y += 0.08 * sin(p * TAU * 2) * swell(p);
      twinkle(p);
    },
    (p) => { // a twirl, trousers a moment behind the shirt
      top.rotation.y = TAU * ease(part(p, 0.05, 0.75));
      pants.rotation.y = TAU * ease(part(p, 0.2, 0.92));
      top.position.y += 0.1 * swell(p);
      moon.rotation.z += TAU * ease(p);
      twinkle(p);
    },
    (p) => { // the stars fly a round, and the pajamas jump to catch them
      const a = TAU * ease(p), hop = abs(sin(p * TAU * 2)) * swell(p);
      twinkles.forEach((s) => {
        const { x, y } = s.position;
        s.position.set(x * cos(a) - y * sin(a) * 1.2, y * cos(a) + (x * sin(a)) / 1.2, -0.1);
        s.scale.setScalar(1 + 0.6 * swell(p));
        s.rotation.z = a;
      });
      top.position.y += 0.34 * hop;
      pants.position.y += 0.22 * hop;
      top.rotation.z = 0.1 * sin(p * TAU * 2) * swell(p);
    },
  ]);
}
