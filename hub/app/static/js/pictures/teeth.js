import { TAU, C, swell, part, ease, mesh, group, clay, star, smileShape, onto, face, bubbles, egg, limb, brick } from "../routine-kit.js";

const { sin, min, max } = Math;

export default function teeth() {
  const shape = [
    egg([0, 0.12, 0], [0.8, 0.62, 0.58]), egg([-0.4, 0.5, 0], [0.42, 0.38, 0.46]), egg([0.4, 0.5, 0], [0.42, 0.38, 0.46]),
    limb([-0.38, -0.2, 0], [-0.4, -0.78, 0], 0.36, 0.2), limb([0.38, -0.2, 0], [0.4, -0.78, 0], 0.36, 0.2),
  ];
  const dull = clay(shape, "#e6dfc8", { k: 0.3, detail: 56 }), shiny = mesh(dull.geometry, "#ffffff", { glossy: true, roughness: 0.2, clearcoat: 1 });
  const smudge = (x, y, size, color) => onto(shape, 0.3, group([
    clay([egg([-0.05, 0.02, 0], [0.12, 0.09, 0.035]), egg([0.07, -0.02, 0], [0.09, 0.08, 0.03])], color, { k: 0.06, detail: 22 }, { matte: true, scale: size }),
  ]), x, y);
  const cavity = onto(shape, 0.3, group([
    clay([egg([0, 0, 0], [0.15, 0.13, 0.035])], "#8a5f38", { detail: 22 }, { matte: true }), clay([egg([0.01, 0, 0.012], [0.1, 0.085, 0.035])], "#3a2118", { detail: 22 }, { matte: true }),
  ]), -0.3, 0.58);
  const dirt = [smudge(0.1, 0.62, 0.9, "#97794a"), cavity, smudge(-0.63, 0.36, 0.8, "#83673d"), smudge(0.42, -0.42, 0.85, "#97794a"), smudge(-0.4, -0.5, 1, "#83673d")];
  const glints = [[-0.72, 0.72, 0.34, 0.17], [0.52, -0.3, 0.5, 0.12], [-0.72, -0.42, 0.34, 0.11]].map(([x, y, z, r]) => {
    const s = star(r, "#fffbe6", { pos: [x, y, z], emissive: "#fff3b0", emissiveIntensity: 0.7 });
    s.userData.r = r;
    return s;
  });
  const mouth = (y, look) => onto(shape, 0.3, group([mesh(smileShape, C.ink, { scale: 1.2, ...look })]), 0, y, 0.004);
  const brow = (s) => onto(shape, 0.3, clay([limb([s * -0.09, 0.045, 0], [s * 0.09, -0.045, 0], 0.03, 0.026)], C.ink, { detail: 20 }), s * 0.33, 0.4, 0.015);
  const happy = mouth(0.14), sad = group([mouth(0.02, { rot: [0, 0, Math.PI], pos: [0, -0.1, 0] }), brow(-1), brow(1)]);
  const tooth = group([dull, shiny, face(shape, 0.3, 1.2, 0, 0.14, false), happy, sad, ...dirt, ...glints], { pos: [-0.36, 0, 0] });
  const brush = group([
    clay([limb([-0.36, 0, 0], [0.42, 0, 0], 0.15), limb([0.4, 0, 0], [1.3, 0, 0], 0.1, 0.17)], C.pink, { k: 0.12, detail: 60 }),
    clay([brick([0, -0.2, 0], [0.42, 0.15, 0.14], 0.05)], C.sky, { detail: 34 }), clay([brick([0, -0.13, 0], [0.43, 0.09, 0.145], 0.04)], C.white, { detail: 34 }),
    clay([egg([-0.22, -0.37, 0], [0.16, 0.12, 0.14]), egg([0, -0.38, 0], [0.18, 0.14, 0.15]), egg([0.22, -0.37, 0], [0.16, 0.12, 0.14])], "#b9f5dc", { k: 0.06, detail: 34 }),
  ]);
  const foam = bubbles([[-0.7, 0.4, 0.8, 0.14], [-0.2, 0.5, 0.85, 0.17], [0.15, 0.3, 0.85, 0.12], [-0.45, 0.6, 0.8, 0.11], [0, 0.6, 0.85, 0.13]], 0.75);
  return {
    group: group([tooth, brush, foam.group], { pos: [-0.05, 0, 0] }),
    tick(p, done = false, justDone = false) { // finishing the step scrubs the dirt off spot by spot; after that the tooth stays clean
      const q = !done ? 0 : justDone && p > 0 ? p : 1;
      const near = ease(min(1, swell(p) * 1.8)), scrub = sin(p * TAU * 6) * near;
      brush.position.set(0.68 - 0.76 * near + scrub * 0.26, 0.62 + 0.24 * near, 0.4 + 0.5 * near);
      brush.rotation.set(-0.9 * near, 0.15, -0.95 + 0.85 * near);
      tooth.rotation.z = scrub * 0.07;
      foam.tick(p);
      shiny.visible = q > 0.5;
      dull.visible = sad.visible = !shiny.visible;
      happy.visible = shiny.visible;
      dirt.forEach((d, i) => {
        const left = 1 - part(q, 0.2 + i * 0.09, 0.32 + i * 0.09);
        d.visible = left > 0;
        d.scale.setScalar(max(0.001, left));
      });
      glints.forEach((s, i) => {
        const shine = part(q, 0.72 + i * 0.06, 0.84 + i * 0.06);
        s.visible = shine > 0;
        s.scale.setScalar(max(0.001, s.userData.r * shine * (1 + 0.5 * sin(shine * Math.PI))));
      });
    },
  };
}
