import { TAU, C, swell, ease, group, clay, ball, bubbles, egg, limb, rope, brick, custom } from "../routine-kit.js";

const { PI, sin, cos, abs, max, hypot } = Math;

export default function bath() {
  const duck = group([
    clay([egg([0, 0, 0], [0.44, 0.3, 0.34]), egg([0.24, 0.4, 0], [0.28, 0.27, 0.26]), limb([-0.3, 0.05, 0], [-0.52, 0.24, 0], 0.16, 0.05)], C.yellow, { k: 0.14, detail: 50 }),
    clay([egg([0.53, 0.35, 0], [0.16, 0.05, 0.13]), egg([0.5, 0.31, 0], [0.12, 0.045, 0.1])], C.orange, { k: 0.02, detail: 26 }),
    ...[-1, 1].flatMap((s) => [
      clay([limb([0.06, 0.02, s * 0.31], [-0.24, 0.1, s * 0.33], 0.12, 0.05)], "#ffbe1a", { detail: 24 }),
      ball(0.05, C.ink, { pos: [0.4, 0.47, s * 0.19], scale: [0.8, 1.1, 0.6], glossy: true }), ball(0.018, C.white, { pos: [0.42, 0.495, s * 0.217] }), ball(0.055, "#ff9a7a", { pos: [0.41, 0.36, s * 0.215], scale: [0.9, 0.6, 0.35], matte: true }),
    ]),
  ]);
  const suds = clay([...Array(15)].map((_, i) => {
    const a = (i / 15) * TAU, r = 0.17 + (i % 3) * 0.045;
    return egg([cos(a) * 0.93, 0.02 + (i % 2) * 0.05, sin(a) * 0.5], [r, r, r]);
  }), C.white, { k: 0.07, detail: 60 }, { matte: true, emissive: "#ffffff", emissiveIntensity: 0.08 });
  const tub = group([
    clay([egg([0, 0.02, 0], [1.2, 0.76, 0.76])], C.white, { cut: [brick([0, 1.02, 0], [3, 1, 3], 0.01), egg([0, 0.12, 0], [1.08, 0.66, 0.66])], soft: 0.05, detail: 64 }),
    clay([custom((x, y, z) => hypot((hypot(x / 1.6, z) - 0.755) * 1.15, y - 0.02) - 0.095, [-1.36, -0.08, -0.87, 1.36, 0.12, 0.87])], C.pink, { detail: 60 }),
    clay([custom((x, y, z) => max((hypot(x / 1.6, z) - 0.72) * 0.9, abs(y + 0.03) - 0.03), [-1.2, -0.1, -0.76, 1.2, 0.06, 0.76])], C.water, { detail: 44 }, { roughness: 0.08, clearcoat: 1 }),
    ...[[-0.66, 0.36], [0.66, 0.36], [-0.66, -0.36], [0.66, -0.36]].map(([x, z]) => clay([limb([x * 0.9, -0.5, z * 0.9], [x, -0.72, z], 0.14, 0.1), egg([x * 1.05, -0.78, z * 1.08], [0.15, 0.1, 0.14])], C.yellow, { k: 0.08, detail: 24 })),
    clay([rope([[-1.16, 0.02, 0], [-1.17, 0.5, 0], ...[...Array(9)].map((_, i) => { const a = PI - (i / 8) * PI; return [-0.98 + cos(a) * 0.19, 0.55 + sin(a) * 0.19, 0]; }), [-0.79, 0.46, 0]], 0.085)], C.yellow, { detail: 50 }),
    ...[-1, 1].map((s) => clay([egg([-1.17, 0.3, s * 0.17], [0.1, 0.1, 0.1])], s < 0 ? C.red : C.sky, { detail: 18 })),
  ]);
  const pops = bubbles([[-0.8, 0.3, 0.3, 0.14], [-0.4, 0.3, 0.45, 0.11], [0.75, 0.3, 0.35, 0.18], [0.4, 0.3, 0.45, 0.11], [-0.65, 0.4, 0, 0.13], [0.9, 0.4, 0, 0.1]], 0.95);
  return {
    group: group([tub, suds, duck, pops.group], { rot: [0, -0.2, 0] }),
    tick(p) {
      const e = swell(p);
      duck.position.set(0.08 + 0.42 * sin(p * TAU) * e, 0.28 + 0.13 * abs(sin(p * TAU * 3)) * e, 0.05);
      duck.rotation.set(0, -0.35 + TAU * ease(p), 0.16 * sin(p * TAU * 3) * e);
      suds.scale.set(1, 1 + 0.18 * sin(p * TAU * 3) * e, 1);
      pops.tick(p);
    },
  };
}
