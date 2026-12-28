import { TAU, C, swell, ease, group, clay, face, bubbles, egg, limb, brick } from "../routine-kit.js";

const { sin, min } = Math;

export default function teeth() {
  const shape = [
    egg([0, 0.12, 0], [0.8, 0.62, 0.58]), egg([-0.4, 0.5, 0], [0.42, 0.38, 0.46]), egg([0.4, 0.5, 0], [0.42, 0.38, 0.46]),
    limb([-0.38, -0.2, 0], [-0.4, -0.78, 0], 0.36, 0.2), limb([0.38, -0.2, 0], [0.4, -0.78, 0], 0.36, 0.2),
  ];
  const tooth = group([clay(shape, C.white, { k: 0.3, detail: 56 }), face(shape, 0.3, 1.2, 0, 0.14)], { pos: [-0.36, 0, 0] });
  const brush = group([
    clay([limb([-0.36, 0, 0], [0.42, 0, 0], 0.15), limb([0.4, 0, 0], [1.3, 0, 0], 0.1, 0.17)], C.pink, { k: 0.12, detail: 60 }),
    clay([brick([0, -0.2, 0], [0.42, 0.15, 0.14], 0.05)], C.sky, { detail: 34 }), clay([brick([0, -0.13, 0], [0.43, 0.09, 0.145], 0.04)], C.white, { detail: 34 }),
    clay([egg([-0.22, -0.37, 0], [0.16, 0.12, 0.14]), egg([0, -0.38, 0], [0.18, 0.14, 0.15]), egg([0.22, -0.37, 0], [0.16, 0.12, 0.14])], "#b9f5dc", { k: 0.06, detail: 34 }),
  ]);
  const foam = bubbles([[-0.7, 0.4, 0.8, 0.14], [-0.2, 0.5, 0.85, 0.17], [0.15, 0.3, 0.85, 0.12], [-0.45, 0.6, 0.8, 0.11], [0, 0.6, 0.85, 0.13]], 0.75);
  return {
    group: group([tooth, brush, foam.group], { pos: [-0.05, 0, 0] }),
    tick(p) {
      const near = ease(min(1, swell(p) * 1.8)), scrub = sin(p * TAU * 6) * near;
      brush.position.set(0.68 - 0.76 * near + scrub * 0.26, 0.62 + 0.24 * near, 0.4 + 0.5 * near);
      brush.rotation.set(-0.9 * near, 0.15, -0.95 + 0.85 * near);
      tooth.rotation.z = scrub * 0.07;
      foam.tick(p);
    },
  };
}
