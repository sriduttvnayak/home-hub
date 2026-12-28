import { TAU, C, swell, group, smooth, box, strip, cut, star, bow, part, ease, shows } from "../routine-paper.js";

const { sin, cos, abs, max, min } = Math;

export default function shoes() {
  const bows = [];
  const shoe = (x, y, z) => {
    const knot = bow(0.95, C.yellow, -0.06, 0.52, 0.1, -0.5, "#ffb52e");
    bows.push(knot);
    return group([
      cut(smooth([[-0.62, 0.62], [-0.44, 0.72], [-0.2, 0.7], [-0.1, 0.5], [-0.2, 0.2], [-0.5, 0.3]]), C.blush, -0.05), // the tongue and lining
      cut([...smooth([[-0.86, 0.5], [-0.72, 0.52], [-0.56, 0.36], [-0.34, 0.36], [-0.14, 0.5], [0.06, 0.34], [0.34, 0.1], [0.74, 0.0], [0.94, -0.2], [0.95, -0.42], [0, -0.44], [-0.88, -0.42], [-0.9, 0]])], C.pink, 0),
      cut(smooth([[0.46, 0.06], [0.76, 0.0], [0.95, -0.2], [0.96, -0.42], [0.5, -0.42], [0.36, -0.2]]), C.white, 0.045),
      cut(smooth([[-0.88, 0.48], [-0.7, 0.44], [-0.6, 0.1], [-0.66, -0.42], [-0.9, -0.42], [-0.92, 0]]), "#e0448a", 0.045),
      cut(box(2.0, 0.24, 0.11), C.white, 0.09, { x: 0.03, y: -0.46 }), cut(box(1.88, 0.07, 0.03), C.sky, 0.135, { x: 0.03, y: -0.45 }),
      ...[0, 1, 2].map((i) => cut(strip([[-0.02 + i * 0.15, 0.36 - i * 0.12], [-0.14 + i * 0.14, 0.16 - i * 0.11]], 0.075), C.white, 0.05)),
      star(0.2, C.yellow, 0.05, { x: -0.32, y: -0.08 }), knot,
    ], { pos: [x, y, z] });
  };
  const pair = [shoe(0.2, -0.24, 0.2), shoe(-0.26, 0.24, -0.25)];
  /** Lift the toe (positive) or the heel (negative), with the other end staying on the ground. */
  const tilt = (s, turn) => {
    const x = turn > 0 ? -0.9 : 0.9, y = -0.5;
    s.rotation.z = turn;
    s.position.x += x - (x * cos(turn) - y * sin(turn));
    s.position.y += y - (x * sin(turn) + y * cos(turn));
  };
  return shows(group(pair, { scale: 1.06 }), [
    (p) => pair.forEach((s, i) => { // hop, hop: one foot then the other
      const hop = max(0, sin((p * 3 + i * 0.5) * TAU)) * min(1, swell(p) * 3);
      s.position.y += hop * (i ? 0.42 : 0.24);
      s.rotation.z = hop * 0.3;
    }),
    (p) => pair.forEach((s, i) => { // tapping toes in turn
      tilt(s, 0.36 * max(0, sin((p * 4 + i * 0.5) * TAU)) * min(1, swell(p) * 2));
    }),
    (p) => pair.forEach((s, i) => { // both feet jump high together and click
      const up = swell(part(p, 0.08, 0.78)), click = sin(part(p, 0.2, 0.66) * TAU * 2) ** 2;
      s.position.y += 0.62 * up + (i ? -0.14 : 0.14) * click;
      s.rotation.z = (i ? -0.16 : 0.16) * click + 0.12 * up;
    }),
    (p) => pair.forEach((s, i) => { // the bows come undone and tie themselves again
      const q = part(p, 0.05 + i * 0.15, 0.8 + i * 0.15), e = swell(q);
      bows[i].rotation.z += TAU * 2 * ease(q);
      bows[i].scale.multiplyScalar(1 - 0.75 * swell(part(q, 0, 0.5)) + 0.7 * swell(part(q, 0.5, 1)));
      s.rotation.z = 0.06 * sin(q * TAU * 3) * e;
      s.position.y += 0.08 * abs(sin(q * TAU * 2)) * e;
    }),
    (p) => pair.forEach((s, i) => { // walking on the spot
      const stride = (p * 3 + i * 0.5) * TAU, e = min(1, swell(p) * 1.6);
      s.position.x += 0.34 * cos(stride) * e * swell(p);
      s.position.y += 0.26 * max(0, sin(stride)) * e;
      s.rotation.z = 0.22 * sin(stride) * e;
    }),
    (p) => pair.forEach((s, i) => { // a somersault each
      const q = part(p, 0.04 + i * 0.32, 0.6 + i * 0.32);
      s.position.y += (i ? 0.12 : 0.6) * swell(q);
      s.rotation.z = TAU * ease(q);
      s.scale.setScalar(1 - 0.25 * swell(q)); // room to turn over
    }),
  ]);
}
