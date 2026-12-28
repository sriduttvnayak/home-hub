import { TAU, C, swell, group, clay, ball, star, bow, egg, limb, brick, puck } from "../routine-kit.js";

const { sin, abs } = Math;

export default function pajamas() {
  const cloth = { roughness: 0.55, clearcoat: 0.2 };
  const top = group([
    clay([brick([0, 0, 0], [0.42, 0.46, 0.2], 0.17), limb([-0.32, 0.28, 0], [-0.66, 0, 0], 0.2, 0.18), limb([0.32, 0.28, 0], [0.66, 0, 0], 0.2, 0.18)], C.blue, { k: 0.1, cut: [egg([0, 0.56, 0.06], [0.2, 0.2, 0.3])], detail: 60 }, cloth),
    ...[-1, 1].flatMap((s) => [
      clay([puck([s * 0.755, -0.075, 0], 0.215, 0.075, 0.06, [0, 0, s * 0.89])], C.cream, { detail: 28 }, cloth),
      clay([puck([s * 0.81, -0.12, 0], 0.15, 0.04, 0.03, [0, 0, s * 0.89])], "#2f3f9e", { detail: 20 }, cloth),
      clay([limb([s * 0.05, 0.27, 0.2], [s * 0.2, 0.45, 0.12], 0.05, 0.075), limb([s * 0.05, 0.27, 0.2], [s * 0.24, 0.32, 0.18], 0.045, 0.05)], C.cream, { k: 0.09, detail: 30 }, cloth),
    ]),
    ...[0.12, -0.1, -0.32].map((y) => ball(0.052, C.white, { pos: [0, y, 0.2], scale: [1, 1, 0.55] })), star(0.15, C.yellow, { pos: [-0.24, -0.02, 0.2] }), star(0.12, C.yellow, { pos: [0.24, -0.24, 0.2] }), star(0.1, C.yellow, { pos: [0.25, 0.1, 0.2] }),
  ], { pos: [0, 0.52, 0.06] });
  const pants = group([
    clay([brick([0, 0.18, 0], [0.41, 0.19, 0.19], 0.15), limb([-0.2, 0.1, 0], [-0.24, -0.58, 0], 0.2, 0.19), limb([0.2, 0.1, 0], [0.24, -0.58, 0], 0.2, 0.19)], "#4866ee", { k: 0.07, cut: [brick([0, -1.12, 0], [2, 0.5, 2], 0.01)], soft: 0.05, detail: 54 }, cloth),
    ...[-0.24, 0.24].map((x) => clay([puck([x, -0.6, 0], 0.215, 0.075, 0.06)], C.cream, { detail: 26 }, cloth)), clay([brick([0, 0.27, 0], [0.43, 0.075, 0.215], 0.07)], C.cream, { detail: 34 }, cloth), bow(0.6, C.yellow, { pos: [0, 0.27, 0.25] }),
    star(0.14, C.yellow, { pos: [-0.24, -0.16, 0.2] }), star(0.12, C.yellow, { pos: [0.24, -0.34, 0.2] }),
  ], { pos: [0, -0.3, 0] });
  const moon = group([clay([egg([0, 0, 0], [0.46, 0.46, 0.2])], C.yellow, { cut: [egg([0.26, 0.06, 0], [0.36, 0.36, 0.6])], soft: 0.08, detail: 40 }, { emissive: "#ffb300", emissiveIntensity: 0.12 })], { pos: [1.2, 0.72, -0.1] });
  const twinkles = [[-1.2, 0.86, 0.2], [-1.08, -0.4, 0.15], [1.12, -0.35, 0.17]].map(([x, y, r]) => { const s = star(r, "#ffe680", { pos: [x, y, -0.1] }); s.userData.r = r; return s; });
  return {
    group: group([top, pants, moon, ...twinkles], { rot: [0, -0.16, 0] }),
    tick(p) {
      const e = swell(p), sway = sin(p * TAU * 2) * e;
      top.rotation.set(0, 0.5 * sway, 0.1 * sway);
      top.position.y = 0.52 + 0.14 * abs(sin(p * TAU * 2)) * e;
      pants.rotation.set(0, -0.4 * sway, -0.09 * sway);
      moon.rotation.z = -0.3 + 0.5 * sway;
      twinkles.forEach((s, i) => { s.scale.setScalar(s.userData.r * (1 + 0.5 * sin(p * TAU * 3 + i * 2) * e)); s.rotation.z = p * TAU * 0.4; });
    },
  };
}
