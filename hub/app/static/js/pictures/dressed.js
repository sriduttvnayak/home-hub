import { THREE, TAU, C, swell, ease, mesh, group, clay, star, bow, egg, limb, loop } from "../routine-kit.js";

const { PI, sin, cos, abs, max, hypot, atan2 } = Math;

export default function dress() {
  /** One ruffled layer of skirt: a bell from `top` to `hem` whose folds deepen towards a soft rolled edge. */
  const layer = (top, hem, r0, r1, color, waves, turn) => {
    const line = [...Array(19)].map((_, i) => { const u = i / 18; return [r0 + (r1 - r0) * (0.35 * u + 0.65 * u * u), top + (hem - top) * u, u]; });
    [[0.012, -0.028], [-0.012, -0.045], [-0.04, -0.035], [-0.055, 0]].forEach(([x, y]) => line.push([r1 + x, hem + y, 1]));
    const g = new THREE.LatheGeometry(line.map(([x, y]) => new THREE.Vector2(x, y)), 144), v = g.attributes.position;
    for (let i = 0; i < v.count; i++) {
      const u = line[i % line.length][2], x = v.getX(i), z = v.getZ(i), ripple = cos(atan2(z, x) * waves + turn) * u * u;
      const grow = 1 + (0.075 * ripple) / hypot(x, z);
      v.setXYZ(i, x * grow, v.getY(i) - 0.022 * ripple, z * grow);
    }
    g.computeVertexNormals();
    return mesh(g, color, { side: THREE.DoubleSide, roughness: 0.5, clearcoat: 0.25, rot: [0, PI, 0] });
  };
  const gown = group([
    layer(0.02, -0.98, 0.3, 1, C.pink, 10, 0), layer(0.06, -0.66, 0.3, 0.82, C.blush, 9, 1), layer(0.1, -0.34, 0.29, 0.62, C.pink, 8, 2),
    clay([egg([0, 0.42, 0], [0.4, 0.38, 0.29]), limb([0, 0.05, 0], [0, 0.3, 0], 0.26, 0.3)], C.pink, { k: 0.15, cut: [egg([0, 0.95, 0.05], [0.25, 0.3, 0.26])], detail: 40 }, { roughness: 0.5, clearcoat: 0.25 }),
    ...[-1, 1].map((s) => clay([egg([s * 0.45, 0.58, 0], [0.24, 0.22, 0.22]), egg([s * 0.54, 0.44, 0], [0.17, 0.1, 0.17])], C.blush, { k: 0.08, detail: 30 })),
    clay([loop([0, 0.1, 0], 0.27, 0.075)], C.yellow, { detail: 34 }), bow(1, C.yellow, { pos: [0, 0.1, 0.34] }),
    clay([loop([0, 0.715, 0.02], 0.225, 0.055, [0.12, 0, 0], 0.86)], C.blush, { detail: 34 }), star(0.17, C.yellow, { pos: [0, 0.47, 0.325] }),
  ], { scale: 1.08 });
  const sparkles = [...Array(5)].map((_, i) => star(0.16, "#fff0a0", { pos: [cos(i * 1.26) * 1.3, sin(i * 2.4) * 0.6, 0.2] }));
  return {
    group: group([gown, ...sparkles]),
    tick(p) {
      gown.rotation.y = TAU * 2 * ease(p);
      gown.scale.set(1.08 + 0.14 * swell(p), 1.08 - 0.04 * swell(p), 1.08 + 0.14 * swell(p));
      gown.position.y = 0.1 * swell(p);
      sparkles.forEach((s, i) => { s.scale.setScalar(max(0.001, 0.16 * abs(sin(p * TAU * 1.5 + i)) * swell(p))); s.rotation.z = p * 4; });
    },
  };
}
