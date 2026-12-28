import { TAU, C, swell, part, ease, group, smooth, mirror, oval, box, strip, cut, star, bubbles } from "../routine-paper.js";

const { sin, cos, abs } = Math;

export default function potty() {
  const lid = group([cut(oval(0.6, 0.54), C.pink, 0, { y: 0.5 }), cut(oval(0.47, 0.41), "#ff7db3", 0.045, { y: 0.5 }), star(0.27, C.yellow, 0.09, { y: 0.5 })], { pos: [0, 0.14, 0.05] });
  const swirl = cut(strip([...Array(26)].map((_, n) => { const a = n * 0.4, r = 0.06 + n * 0.0125; return [cos(a) * r, sin(a) * r]; }), 0.05), C.white, 0);
  const water = group([swirl], { pos: [0, -0.02, 0.16] });
  water.scale.y = 0.36;
  const button = cut(oval(0.1), C.yellow, -0.03, { x: 0.5, y: 0.8 });
  const body = group([
    cut(box(1.42, 0.95, 0.16), "#e9ebf6", -0.1, { y: 0.55 }), cut(box(1.58, 0.17, 0.08), C.pink, -0.05, { y: 1.06 }), button,
    cut(smooth(mirror([[0, 0.16], [0.4, 0.14], [0.66, 0.02], [0.6, -0.3], [0.36, -0.56], [0.32, -0.74], [0.46, -0.98], [0, -1.0]])), C.white, 0.08),
    cut(box(1.0, 0.12, 0.06), "#e9ebf6", 0.13, { y: -0.94 }),
    cut(oval(0.56, 0.2), C.water, 0.12), water,
    cut(oval(0.71, 0.29), C.pink, 0.17, { holes: [oval(0.5, 0.165)] }), lid,
  ], { scale: 1.02 });
  const splash = bubbles([[-0.2, 0, 0.4, 0.1], [0.15, 0, 0.45, 0.14], [0, 0.05, 0.35, 0.08], [0.3, 0, 0.35, 0.1]], 1);
  return {
    group: group([body, splash.group]),
    tick(p) { // the lid swings shut and open, the button goes in, and the water swirls away
      lid.rotation.x = 1.45 * swell(part(p, 0, 0.36));
      button.scale.set(1 - 0.25 * swell(part(p, 0.36, 0.5)), 1 - 0.25 * swell(part(p, 0.36, 0.5)), 1);
      swirl.rotation.z = -TAU * 3 * ease(part(p, 0.42, 1));
      body.scale.y = 1.02 - 0.05 * abs(sin(part(p, 0.4, 0.8) * TAU));
      splash.tick(part(p, 0.45, 1));
    },
  };
}
