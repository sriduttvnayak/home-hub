import { TAU, C, swell, part, ease, mesh, group, clay, face, sculpt, egg, limb, brick, puck, loop } from "../routine-kit.js";

const { sin, cos } = Math;

export default function breakfast() {
  const colors = [C.yellow, C.pink, C.green, C.orange, C.sky];
  const ringShape = sculpt([loop([0, 0, 0], 0.12, 0.068)], { detail: 24 });
  const loopy = (i) => mesh(ringShape, colors[i % 5], { roughness: 0.6, clearcoat: 0.15 });
  const cereal = [...Array(13)].map((_, i) => {
    const r = loopy(i), a = i * 2.4, d = 0.2 * Math.sqrt(i) + 0.02;
    r.position.set(cos(a) * d, 0.36, sin(a) * d);
    r.rotation.set(sin(i * 3) * 0.45, 0, cos(i * 2) * 0.45);
    return r;
  });
  const berry = (x, z, tilt) => group([
    clay([limb([0, 0.05, 0], [0, -0.12, 0], 0.17, 0.08)], C.red, { detail: 26 }),
    clay([0, 1, 2, 3, 4].map((i) => egg([cos(i * 1.257) * 0.09, 0.2, sin(i * 1.257) * 0.09], [0.09, 0.025, 0.045], [0, -i * 1.257, 0])), C.green, { k: 0.03, detail: 30 }),
  ], { pos: [x, 0.46, z], rot: [tilt, 0, tilt * 0.7] });
  const bite = loopy(1);
  bite.position.set(0, 0.1, 0);
  const spoon = group([
    clay([egg([0, 0, 0], [0.22, 0.09, 0.28])], C.white, { cut: [egg([0, 0.09, 0], [0.18, 0.09, 0.23])], soft: 0.03, detail: 36 }),
    clay([limb([0, 0.02, -0.26], [0, 0.16, -0.62], 0.05, 0.06), limb([0, 0.16, -0.62], [0, 0.2, -1.08], 0.06, 0.1)], C.pink, { k: 0.01, detail: 44 }), bite,
  ]);
  const shell = [0, 0.38, 0], size = [1.04, 1.12, 1.04];
  const bowl = group([
    clay([egg(shell, size), puck([0, -0.72, 0], 0.46, 0.09, 0.07)], C.sky, { k: 0.12, cut: [brick([0, 1.38, 0], [2, 1, 2], 0.01), egg([0, 0.4, 0], [0.92, 0.94, 0.92])], soft: 0.1, detail: 80 }),
    clay([puck([0, 0.26, 0], 0.93, 0.05, 0.03)], C.white, { detail: 44 }), ...cereal, berry(-0.42, 0.42, -0.35), berry(0.28, -0.42, 0.3), face([egg(shell, size)], 0.1, 1.2, 0, -0.14),
  ]);
  return {
    group: group([bowl, spoon]),
    tick(p) {
      const up = ease(swell(part(p, 0.25, 1))), dip = swell(part(p, 0, 0.3));
      spoon.position.set(0.52 - 0.2 * up, 0.56 - 0.16 * dip + 0.56 * up, 0.18 + 0.35 * up);
      spoon.rotation.set(-0.1 + 0.05 * up, -2.3, 0.1 * sin(p * TAU * 2));
      bite.visible = p > 0.2 && p < 0.9;
      cereal.forEach((c, i) => { c.position.y = 0.36 + 0.05 * sin(p * TAU * 3 + i) * swell(p); });
      bowl.rotation.y = 0.12 * sin(p * TAU);
    },
  };
}
