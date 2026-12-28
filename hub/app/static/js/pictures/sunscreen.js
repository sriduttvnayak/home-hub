import { TAU, C, swell, part, ease, mesh, group, clay, ball, smileShape, onto, eye, sculpt, egg, limb, brick, puck } from "../routine-kit.js";

const { PI, sin, cos, abs, max, min } = Math;

export default function sunscreen() {
  const spokes = (n, from, to, r0, r1, z, turn = 0) => [...Array(n)].map((_, i) => { const a = (i / n) * TAU + turn; return limb([cos(a) * from, sin(a) * from, z], [cos(a) * to, sin(a) * to, z], r0, r1); });
  // A squeezy tube standing on its cap: round at the bottom, pressed flat at the top
  const tube = group([
    clay([...[-0.33, -0.165, 0, 0.165, 0.33].map((x) => limb([x * 0.3, -0.42, 0], [x, 0.56, 0], 0.27, 0.075)), brick([0, 0.64, 0], [0.45, 0.11, 0.06], 0.05)], C.sky, { k: 0.12, detail: 58 }),
    clay([puck([0, -0.74, 0], 0.29, 0.17, 0.07)], C.white, { detail: 32 }), clay([brick([0, 0.67, 0], [0.475, 0.055, 0.105], 0.05)], C.white, { detail: 40 }),
    group([clay([egg([0, 0, 0], [0.17, 0.17, 0.07])], C.yellow, { detail: 24 }), clay(spokes(8, 0.22, 0.27, 0.036, 0.028, -0.01), C.yellow, { k: 0.01, detail: 48 })], { pos: [0, -0.08, 0.235], rot: [-0.2, 0, 0] }),
  ]);
  const disc = [egg([0, 0, 0], [0.47, 0.47, 0.34])];
  const brow = (s) => onto(disc, 0.1, clay([limb([s * -0.1, -0.05, 0], [s * 0.1, 0.05, 0], 0.036, 0.03)], C.ink, { detail: 24 }), s * 0.17, 0.2, 0.02);
  const cheeks = (color) => [-1, 1].map((s) => onto(disc, 0.1, ball(0.08, color, { scale: [1, 0.7, 0.2], matte: true }), s * 0.31, -0.09, 0.003));
  const mouth = (look) => onto(disc, 0.1, group([mesh(smileShape, C.ink, look)]), 0, -0.13, 0.004);
  const grumpy = group([brow(-1), brow(1), ...cheeks(C.red), mouth({ rot: [0, 0, PI], pos: [0, -0.08, 0] })]);
  const happy = group([...cheeks("#ff8f6b"), mouth({ scale: 1.25, pos: [0, 0.05, 0] })]);
  const sun = group([
    clay(disc, C.yellow, { detail: 42 }), clay(spokes(10, 0.5, 0.68, 0.115, 0.03, -0.04), C.orange, { k: 0.01, detail: 60 }),
    ...[-1, 1].map((s) => onto(disc, 0.1, eye(0.85), s * 0.17, 0.05)), grumpy, happy,
  ], { pos: [0.66, 0.34, 0] });
  const beam = sculpt([limb([0, 0, 0], [0.12, 0, 0], 0.05, 0.035)], { detail: 18 });
  const beams = [...Array(10)].map((_, i) => mesh(beam, i % 2 ? C.red : C.yellow, { rot: [0, 0, (i / 10) * TAU + TAU / 20] }));
  const blobs = [0.12, 0.09, 0.11].map((r) => ball(r, C.white));
  return {
    group: group([tube, sun, ...beams, ...blobs]),
    tick(p, done = false, justDone = false) { // the sun fumes and shoots rays; the tube flips over and squirts cream until it backs off
      happy.visible = done && !(justDone && p > 0 && p < 0.66); // the cream wins it over, and it smiles for the rest of the day
      grumpy.visible = !happy.visible;
      const fume = swell(part(p, 0, 0.5)), aim = ease(part(p, 0.32, 0.46)) * (1 - ease(part(p, 0.8, 0.95))), back = ease(part(p, 0.58, 0.68)) * (1 - ease(part(p, 0.82, 0.97)));
      const grow = 1 + 0.1 * fume - 0.2 * back;
      sun.scale.setScalar(grow);
      sun.position.set(0.66 + 0.1 * back, 0.34 + 0.05 * back, 0);
      sun.rotation.z = 0.07 * sin(p * TAU * 8) * fume - 0.15 * back;
      beams.forEach((b, i) => {
        const a = (i / 10) * TAU + TAU / 20, q = (p * 5) % 1, out = min(1, q / 0.65), again = part(q, 0.65, 1);
        const size = (again ? again : 1 - out * out) * (1 - 0.95 * back), r = (again ? 0.6 + 0.1 * again : 0.7 + 0.42 * out) * grow;
        b.scale.setScalar(max(0.001, size));
        b.position.set(sun.position.x + cos(a) * r, sun.position.y + sin(a) * r, 0);
      });
      const squeeze = abs(sin(part(p, 0.46, 0.78) * PI * 3));
      tube.position.set(-0.74 + 0.04 * aim, -0.05 + 0.02 * aim, 0.2 * aim);
      tube.rotation.set(0, 0.14 * (1 - aim), 1.95 * aim);
      tube.scale.set(1 - 0.12 * squeeze, 1, 1 + 0.1 * squeeze);
      blobs.forEach((b, i) => {
        const q = part(p, 0.48 + i * 0.09, 0.6 + i * 0.09);
        b.visible = q > 0 && q < 1;
        b.position.set(0.12 + 0.34 * q, 0.26 + 0.02 * q + 0.12 * swell(q), 0.25 + 0.1 * q);
        b.scale.setScalar(1 + 0.5 * part(q, 0.75, 1));
      });
    },
  };
}
