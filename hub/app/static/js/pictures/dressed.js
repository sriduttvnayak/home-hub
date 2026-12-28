import { THREE, TAU, C, swell, ease, mesh, group, clay, ball, star, bow, egg, limb, loop } from "../routine-kit.js";

const { PI, sin, cos, abs, max, hypot, atan2, tanh } = Math;
const TOP = 0.08, HEM = -0.8, PLEATS = 14;

/** A school pinafore: pleated skirt with a striped hem, white blouse sleeves, round collar and a neck bow. */
export default function uniform() {
  const blue = "#4a63d8", cloth = { roughness: 0.6, clearcoat: 0.1 };
  /** The skirt between two heights (0 waist, 1 hem), `out` from its surface; the folds are flat-faced like pressed pleats. */
  const skirt = (from, to, out, color) => {
    const line = [...Array(17)].map((_, i) => { const u = from + ((to - from) * i) / 16; return [0.33 + 0.52 * u ** 0.85 + out, TOP + (HEM - TOP) * u, u]; });
    const [r, y] = line[16];
    [[-0.012, -0.022], [-0.04, -0.022], [-0.055, 0]].forEach(([a, b]) => line.push([r + a, y + b, to])); // a soft rolled edge
    const g = new THREE.LatheGeometry(line.map(([a, b]) => new THREE.Vector2(a, b)), 168), v = g.attributes.position;
    for (let i = 0; i < v.count; i++) {
      const u = line[i % line.length][2], x = v.getX(i), z = v.getZ(i);
      const grow = 1 + (0.05 * tanh(1.8 * cos(atan2(z, x) * PLEATS)) * (0.25 + 0.75 * u)) / hypot(x, z);
      v.setXYZ(i, x * grow, v.getY(i), z * grow);
    }
    g.computeVertexNormals();
    return mesh(g, color, { side: THREE.DoubleSide, rot: [0, PI, 0], ...cloth });
  };
  const body = [egg([0, 0.42, 0], [0.4, 0.38, 0.29]), limb([0, 0.05, 0], [0, 0.3, 0], 0.27, 0.31)];
  const outfit = group([
    skirt(0, 1, 0, blue), skirt(0.8, 0.89, 0.014, C.white),
    clay(body, blue, { k: 0.15, cut: [egg([0, 0.95, 0.05], [0.22, 0.3, 0.24])], detail: 40 }, cloth),
    ...[-1, 1].flatMap((s) => [
      clay([egg([s * 0.45, 0.56, 0], [0.23, 0.21, 0.21]), egg([s * 0.55, 0.43, 0], [0.17, 0.12, 0.17])], C.white, { k: 0.08, detail: 30 }, cloth),
      clay([loop([s * 0.6, 0.35, 0], 0.125, 0.045, [0, 0, s * 0.5])], blue, { detail: 26 }, cloth),
      clay([egg([s * 0.16, 0.6, 0.235], [0.2, 0.135, 0.075], [-0.45, s * 0.45, s * -0.35])], C.white, { detail: 28 }, cloth), // collar
    ]),
    clay([loop([0, 0.72, 0.0], 0.215, 0.05, [0.1, 0, 0], 0.86)], C.white, { detail: 34 }, cloth),
    clay([loop([0, 0.09, 0], 0.285, 0.065)], "#3347ad", { detail: 34 }, cloth),
    bow(0.5, C.red, { pos: [0, 0.52, 0.36] }), ball(0.042, C.yellow, { pos: [0, 0.27, 0.31], scale: [1, 1, 0.6] }),
  ], { scale: 1.15 });
  const sparkles = [...Array(5)].map((_, i) => star(0.16, "#fff0a0", { pos: [cos(i * 1.26) * 1.3, sin(i * 2.4) * 0.6, 0.2] }));
  return {
    group: group([outfit, ...sparkles]),
    tick(p) {
      outfit.rotation.y = TAU * 2 * ease(p);
      outfit.scale.set(1.15 + 0.14 * swell(p), 1.15 - 0.04 * swell(p), 1.15 + 0.14 * swell(p));
      outfit.position.y = 0.1 * swell(p);
      sparkles.forEach((s, i) => { s.scale.setScalar(max(0.001, 0.16 * abs(sin(p * TAU * 1.5 + i)) * swell(p))); s.rotation.z = p * 4; });
    },
  };
}
