import { C, swell, part, ease, mesh, sculpt, group, clay, ball, star, bow, face, egg, limb, brick } from "../routine-kit.js";

const { max, min, sin, cos, PI } = Math;

export default function combHair() {
  const skin = "#f2b78f", hair = "#5a3428", silk = { roughness: 0.42, clearcoat: 0.35 };
  const shape = [egg([0, -0.06, 0], [0.74, 0.7, 0.68]), egg([-0.34, -0.26, 0.2], [0.34, 0.3, 0.38]), egg([0.34, -0.26, 0.2], [0.34, 0.3, 0.38])];
  // One full bob: a cap, a thick curtain behind the face, and a front lock each side that flips out at the end
  const mane = [egg([0, 0.12, -0.06], [0.86, 0.82, 0.8]), brick([0, -0.32, -0.2], [0.84, 0.56, 0.42], 0.36), ...[-1, 1].flatMap((s) => [
    limb([s * 0.7, 0.05, 0.14], [s * 0.78, -0.56, 0.16], 0.2, 0.25), limb([s * 0.78, -0.62, 0.16], [s * 1.02, -0.74, 0.2], 0.22, 0.1),
  ])];
  const loose = clay(mane, hair, { k: 0.2, cut: [egg([-0.04, -0.42, 0.7], [0.63, 0.86, 0.8], [0, 0, 0.12])], soft: 0.09, detail: 62 }, silk);
  // Bed hair: thick tufts poking out every which way (angle, length, sideways lean, depth), and a strand over the forehead
  const tufts = clay([
    ...[[196, 0.34, -0.3, 0.1], [160, 0.42, 0.28, 0], [131, 0.36, -0.26, 0.15], [107, 0.5, 0.2, -0.1], [84, 0.4, -0.3, 0.12], [60, 0.52, 0.12, 0], [36, 0.36, -0.28, 0.15], [10, 0.42, 0.26, 0]].map(([deg, long, lean, z]) => {
      const a = (deg * PI) / 180, at = (r, turn) => [cos(a + turn) * r, 0.12 + sin(a + turn) * r, z];
      return limb(at(0.62, 0), at(0.8 + long, lean), 0.27, 0.045);
    }),
    limb([0.16, 0.7, 0.46], [-0.1, 0.38, 0.76], 0.15, 0.04),
  ], hair, { k: 0.1, detail: 52 }, silk);
  // Combed: a smooth cap, and a ponytail each side that hangs from its bow and flicks out; the left one is the right one mirrored
  const cap = clay([egg([0, 0.12, -0.06], [0.84, 0.8, 0.79])], hair, { cut: [egg([0, -0.4, 0.7], [0.64, 0.85, 0.8])], soft: 0.07, detail: 46 }, silk);
  const lock = [[0, 0, 0, 0.13], [0.22, 0.03, 0, 0.21], [0.37, -0.32, 0.03, 0.26], [0.36, -0.72, 0.05, 0.19], [0.52, -1.02, 0.07, 0.035]];
  const tail = sculpt(lock.slice(1).map(([x, y, z, r], i) => limb(lock[i].slice(0, 3), [x, y, z], lock[i][3], r)), { k: 0.16, detail: 38 });
  const tails = [-1, 1].map((s) => group([
    mesh(tail, hair, { scale: [s, 1, 1], ...silk }), bow(0.85, C.pink, { pos: [s * 0.02, 0.06, 0.2], rot: [-0.15, s * 0.3, s * -0.35] }),
  ], { pos: [s * 0.76, 0.4, 0.05] }));
  const head = group([
    clay(shape, skin, { k: 0.12, detail: 48 }, { roughness: 0.55, clearcoat: 0.2 }),
    loose, tufts, cap, ...tails,
    face(shape, 0.12, 1.1, 0, -0.14), ball(0.05, "#e79a78", { pos: [0, -0.15, 0.69], roughness: 0.5 }),
  ]);
  const comb = group([clay([
    limb([0.16, 0.42, 0], [0.16, -0.36, 0], 0.115), limb([0.16, -0.36, 0], [0.2, -0.92, 0], 0.1, 0.13),
    ...[...Array(6)].map((_, i) => limb([0.12, 0.42 - i * 0.145, 0], [-0.24, 0.42 - i * 0.145, 0], 0.052, 0.04)),
  ], C.purple, { k: 0.03, detail: 66 }), star(0.11, C.yellow, { pos: [0.19, -0.72, 0.11] })]);
  const shine = [[-0.95, 0.75, 0.17], [0.55, 0.95, 0.14], [-0.1, 1.08, 0.12], [-1.15, -0.1, 0.13]].map(([x, y, r]) => { const s = star(r, "#fff0a0", { pos: [x, y, 0.4] }); s.userData.r = r; return s; });
  return {
    group: group([head, comb, ...shine], { pos: [-0.18, 0, 0], scale: 0.98 }),
    tick(p, done = false, justDone = false) { // three long strokes down the hair, then it sparkles
      // Finishing the step combs the tufts flat and ties two ponytails; the comb is put away and they stay
      const now = !done ? 0 : justDone && p > 0 ? p : 1, tied = part(now, 0.58, 0.76), stowed = ease(part(now, 0.78, 0.92));
      const near = ease(part(p, 0.04, 0.16)) * (1 - ease(part(p, 0.7, 0.84))), q = part(p, 0.14, 0.72) * 3, stroke = q % 1;
      const down = ease(min(1, stroke / 0.68)) * (1 - ease(part(stroke, 0.68, 1))), away = swell(part(stroke, 0.66, 1));
      comb.position.set(1.36 - near * (0.46 - 0.3 * away), 0.04 + near * (0.42 - 0.75 * down), 0.2 + 0.32 * near);
      comb.rotation.set(0, -0.35 * near, -0.14 + near * (0.14 - 0.12 * down));
      head.rotation.set(0, 0.12 * near, -0.07 * near * down);
      head.position.x = 0.18 * stowed;
      comb.visible = stowed < 1;
      comb.scale.setScalar(max(0.001, 1 - stowed));
      const wild = 1 - part(now, 0.16, 0.56);
      tufts.visible = wild > 0;
      tufts.scale.setScalar(0.72 + 0.28 * wild);
      loose.visible = tied === 0;
      cap.visible = !loose.visible;
      tails.forEach((t, i) => {
        t.visible = cap.visible;
        t.scale.setScalar(max(0.001, ease(tied) * (1 + 0.25 * sin(tied * PI))));
        t.rotation.z = (i ? 1 : -1) * 0.35 * sin(part(now, 0.7, 1) * PI * 3) * (1 - part(now, 0.7, 1)); // a little bounce
      });
      shine.forEach((s, i) => { const t = part(p, 0.66 + i * 0.05, 0.84 + i * 0.05); s.visible = t > 0 && t < 1; s.scale.setScalar(max(0.001, s.userData.r * swell(t))); s.rotation.z = t * 2; });
    },
  };
}
