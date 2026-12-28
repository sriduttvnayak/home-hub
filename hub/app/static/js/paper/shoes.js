import { TAU, C, swell, group, smooth, box, strip, cut, star, bow } from "../routine-paper.js";

const { sin, max, min } = Math;

export default function shoes() {
  const shoe = (x, y, z) => {
    const s = group([
      cut(smooth([[-0.62, 0.62], [-0.44, 0.72], [-0.2, 0.7], [-0.1, 0.5], [-0.2, 0.2], [-0.5, 0.3]]), C.blush, -0.05), // the tongue and lining
      cut([...smooth([[-0.86, 0.5], [-0.72, 0.52], [-0.56, 0.36], [-0.34, 0.36], [-0.14, 0.5], [0.06, 0.34], [0.34, 0.1], [0.74, 0.0], [0.94, -0.2], [0.95, -0.42], [0, -0.44], [-0.88, -0.42], [-0.9, 0]])], C.pink, 0),
      cut(smooth([[0.46, 0.06], [0.76, 0.0], [0.95, -0.2], [0.96, -0.42], [0.5, -0.42], [0.36, -0.2]]), C.white, 0.045),
      cut(smooth([[-0.88, 0.48], [-0.7, 0.44], [-0.6, 0.1], [-0.66, -0.42], [-0.9, -0.42], [-0.92, 0]]), "#e0448a", 0.045),
      cut(box(2.0, 0.24, 0.11), C.white, 0.09, { x: 0.03, y: -0.46 }), cut(box(1.88, 0.07, 0.03), C.sky, 0.135, { x: 0.03, y: -0.45 }),
      ...[0, 1, 2].map((i) => cut(strip([[-0.02 + i * 0.15, 0.36 - i * 0.12], [-0.14 + i * 0.14, 0.16 - i * 0.11]], 0.075), C.white, 0.05)),
      star(0.2, C.yellow, 0.05, { x: -0.32, y: -0.08 }), bow(0.95, C.yellow, -0.06, 0.52, 0.1, -0.5, "#ffb52e"),
    ]);
    s.userData = { x, y, z };
    return s;
  };
  const pair = [shoe(0.2, -0.24, 0.2), shoe(-0.26, 0.24, -0.25)];
  return {
    group: group(pair, { scale: 1.06 }),
    tick(p) {
      pair.forEach((s, i) => { // hop, hop: one foot then the other
        const hop = max(0, sin((p * 3 + i * 0.5) * TAU)) * min(1, swell(p) * 3), { x, y, z } = s.userData;
        s.position.set(x, y + hop * (i ? 0.42 : 0.24), z);
        s.rotation.z = hop * 0.3;
      });
    },
  };
}
