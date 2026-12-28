import { THREE, TAU, C, swell, part, ease, mesh, group, clay, star, egg, limb, rope, brick, custom } from "../routine-kit.js";

const { PI, sin, cos, abs, max, min, hypot } = Math;

export default function story() {
  const rise = (x) => 0.15 * sin(min(1, abs(x) / 1.02) * PI * 0.88); // how the open pages curve up from the middle
  const leaf = () => { // one page to turn, hinged at the spine
    const g = new THREE.PlaneGeometry(1, 1.24, 18, 1), v = g.attributes.position;
    for (let i = 0; i < v.count; i++) { const x = v.getX(i) + 0.5; v.setX(i, x); v.setZ(i, rise(x)); }
    g.computeVertexNormals();
    return mesh(g, C.cream, { side: THREE.DoubleSide, matte: true, pos: [0, 0, 0.2] });
  };
  const turning = [leaf(), leaf()];
  const block = (s) => custom((x, y, z) => {
    const a = abs(x - s * 0.53) - 0.5 + 0.05, b = abs(y) - 0.64 + 0.05, c = abs(z - 0.02 - rise(x) * 0.5) - 0.1 - rise(x) * 0.5 + 0.05;
    return (hypot(max(a, 0), max(b, 0), max(c, 0)) + min(max(a, b, c), 0) - 0.05) * 0.85;
  }, [s < 0 ? -1.06 : 0, -0.68, -0.14, s < 0 ? 0 : 1.06, 0.68, 0.34]);
  const onPage = (x, y, lift = 0.125) => [x, y, rise(x) + lift];
  const line = (x, y, w) => clay([rope([-1, -0.5, 0, 0.5, 1].map((n) => onPage(x + n * w, y)), 0.032)], "#c3b1ee", { detail: 40 }, { matte: true });
  const bend = (r, color) => clay([rope([...Array(19)].map((_, n) => { const a = (n / 18) * PI; return onPage(-0.53 + cos(a) * r, -0.06 + sin(a) * r); }), 0.05)], color, { detail: 46 });
  const book = group([
    clay([brick([-0.58, 0, -0.1], [0.6, 0.75, 0.07], 0.065), brick([0.58, 0, -0.1], [0.6, 0.75, 0.07], 0.065), limb([0, -0.66, -0.1], [0, 0.66, -0.1], 0.09)], C.pink, { k: 0.05, detail: 60 }),
    clay([block(-1)], C.white, { detail: 46 }, { matte: true }), clay([block(1)], C.white, { detail: 46 }, { matte: true }), ...turning,
    bend(0.35, C.red), bend(0.25, C.yellow), bend(0.15, C.sky),
    ...[-0.86, -0.2].map((x) => clay([egg([x - 0.08, -0.08, rise(x) + 0.14], [0.1, 0.08, 0.07]), egg([x + 0.07, -0.07, rise(x) + 0.14], [0.12, 0.1, 0.08])], "#d9f1ff", { k: 0.05, detail: 24 }, { matte: true })),
    line(-0.53, -0.36, 0.26), line(0.53, 0.3, 0.3), line(0.53, 0.06, 0.3), line(0.5, -0.18, 0.27), star(0.15, C.yellow, { pos: [0.53, -0.42, rise(0.53) + 0.14] }),
    clay([rope([[0.02, 0.6, 0.03], [0.02, -0.6, 0.06], [0.04, -0.72, 0.04], [0.08, -0.82, 0], [0.12, -0.92, -0.04]], 0.05)], C.purple, { detail: 54 }),
  ], { rot: [-0.7, 0, 0], pos: [0, -0.2, 0], scale: 1.08 });
  const magic = [[C.yellow, -0.5], [C.pink, 0], [C.sky, 0.5], [C.green, -0.2], [C.yellow, 0.3]].map(([c, x]) => { const s = star(0.2, c); s.userData.x = x; return s; });
  return {
    group: group([book, ...magic], { scale: 1.1 }),
    tick(p) {
      turning.forEach((t, i) => {
        const q = ease(part(p, 0.05 + i * 0.3, 0.55 + i * 0.3));
        t.visible = q > 0 && q < 1;
        t.rotation.y = -PI * q;
        t.scale.z = 1 - 2 * q || 0.001;
      });
      book.position.y = -0.2 + 0.07 * swell(p);
      magic.forEach((s, i) => {
        const q = part(p, 0.1 + i * 0.1, 0.55 + i * 0.1);
        s.visible = q > 0 && q < 1;
        s.position.set(s.userData.x * (0.6 + q), q * 1.1, 0.5);
        s.scale.setScalar(max(0.001, 0.2 * swell(q)));
        s.rotation.set(0, q * TAU, 0);
      });
    },
  };
}
