import { TAU, C, swell, mesh, group, clay, star, bow, sculpt, touch, egg, rope, brick, loop, custom } from "../routine-kit.js";

const { PI, sin, abs, max, min, hypot } = Math;

export default function shoes() {
  const forms = [egg([-0.4, 0.02, 0], [0.36, 0.44, 0.3]), egg([-0.1, -0.08, 0], [0.42, 0.34, 0.3]), egg([0.42, -0.2, 0], [0.42, 0.3, 0.34])];
  const plan = (x, z, grow) => { // the outline of a foot seen from above: narrower at the heel
    const t = min(1, max(0, (x + 0.44) / 0.86));
    return hypot(x - (-0.44 + 0.86 * t), z) - (0.32 + 0.05 * t + grow);
  };
  const slab = (y, h, grow) => custom((x, y0, z) => {
    const a = plan(x, z, grow) + 0.05, b = abs(y0 - y) - h + 0.05;
    return hypot(max(a, 0), max(b, 0)) + min(max(a, b), 0) - 0.05;
  }, [-0.9, y - h, -0.46, 0.9, y + h, 0.46]);
  const cut = [egg([-0.44, 0.52, 0], [0.25, 0.34, 0.18]), brick([0, -0.9, 0], [2, 0.5, 2], 0.01)];
  const upper = sculpt(forms, { k: 0.3, cut, soft: 0.05, detail: 50 });
  const toe = sculpt(forms.map((f) => custom((x, y, z) => f.d(x, y, z) - 0.03, f.box)), { k: 0.3, cut: [cut[1]], keep: (x, y, z) => 0.5 - x + z * z * 0.7, soft: 0.05, detail: 58 });
  const sole = sculpt([slab(-0.44, 0.115, 0.03)], { detail: 74 }), stripe = sculpt([slab(-0.435, 0.05, 0.045)], { detail: 92 });
  const lift = (x, z) => { const { point, out } = touch(forms, 0.3, [x, 1.2, z], [0, -1, 0]); return point.map((q, i) => q + out[i] * 0.018); };
  const laces = sculpt([0, 1, 2].map((i) => rope([-2, -1, 0, 1, 2].map((n) => lift(-0.04 + i * 0.15, n * 0.075)), 0.042)), { k: 0.01, detail: 48 });
  const knot = lift(-0.12, 0);
  const shoe = (x, z) => {
    const s = group([
      mesh(upper, C.pink, { roughness: 0.45 }), mesh(toe, C.white), mesh(sole, C.white), mesh(stripe, C.sky), mesh(laces, C.white, { matte: true }),
      clay([loop([-0.44, 0.33, 0], 0.2, 0.075, [0, 0, -0.16], 0.86)], C.blush, { detail: 34 }, { matte: true }), bow(0.8, C.yellow, { pos: [knot[0] + 0.02, knot[1] + 0.05, 0], rot: [-0.95, PI / 2, 0, "YXZ"] }),
      star(0.19, C.yellow, { pos: [-0.3, -0.02, 0.33] }), star(0.19, C.yellow, { pos: [-0.3, -0.02, -0.33], rot: [0, PI, 0] }),
    ]);
    s.userData = { x, z };
    return s;
  };
  const pair = [shoe(0.12, 0.46), shoe(-0.12, -0.46)];
  return {
    group: group(pair, { rot: [0, -0.6, 0], scale: 1.32 }),
    tick(p) {
      pair.forEach((s, i) => { // hop, hop: one foot then the other
        const hop = max(0, sin((p * 3 + i * 0.5) * TAU)) * min(1, swell(p) * 3);
        s.position.set(s.userData.x, hop * 0.45, s.userData.z);
        s.rotation.z = hop * 0.35;
      });
    },
  };
}
