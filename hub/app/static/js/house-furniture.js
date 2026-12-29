/* Furniture and device models for the 3D house, in feet. Every piece is centered, with its back toward the top of the plan. */
import { box, tube, ball, lathe, cushion, cut, bend, placed, dice, PI, sin, cos } from "./house-shapes.js";

const around = (n, make) => Array.from({ length: n }, (_, i) => make((i / n) * 2 * PI, i)).flat();
const legs = (w, d, h, name, r = 0.07) => [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => tube(r, r * 0.7, h, name, (a * w) / 2, (b * d) / 2));

const vase = (x, z, y, name = "ceramic") => [
  lathe([[0, 0], [0.14, 0], [0.22, 0.16], [0.2, 0.34], [0.09, 0.5], [0.12, 0.58]], name, x, z, y),
  ...around(5, (a) => ball(0.09, "#e58fb0", x + cos(a) * 0.12, z + sin(a) * 0.12, y + 0.68 + sin(a * 2) * 0.08)),
];
const books = (x, z, y) => [box(0.8, 0.09, 0.55, "#2f6f73", x, z, y, 0.02), box(0.7, 0.08, 0.5, "#d9d2c3", x + 0.03, z, y + 0.09, 0.02, [0, 0.2, 0]), box(0.62, 0.08, 0.45, "#c4573f", x, z, y + 0.17, 0.02, [0, -0.15, 0])];
const tableLamp = (x, z, y, lit) => [
  lathe([[0, 0], [0.24, 0], [0.24, 0.05], [0.07, 0.12], [0.15, 0.4], [0.05, 0.62], [0.03, 0.8]], "brass", x, z, y),
  tube(0.24, 0.4, 0.55, lit ? "shadelit" : "shade", x, z, y + 0.72),
];
const nightstand = (x, z) => [
  box(1.5, 1.45, 1.3, "oak", x, z, 0.2), ...[0.35, 1.0].flatMap((y) => [box(1.3, 0.55, 0.06, "lacquer", x, z + 0.65, y, 0.02), box(0.3, 0.05, 0.08, "brass", x, z + 0.71, y + 0.26, 0.02)]),
  ...tableLamp(x, z - 0.1, 1.65),
];

function bed(w, l, pillows, throwColor) {
  const top = 1.95, sleepers = pillows > 1 ? [-w / 4, w / 4] : [0];
  return [
    ...legs(w - 0.4, l - 0.4, 0.4, "walnut", 0.12), box(w + 0.1, 0.6, l, "oak", 0, 0, 0.35, 0.08),
    box(w + 0.3, 3.3, 0.35, "oak", 0, -l / 2 - 0.1, 0.2, 0.12),
    ...sleepers.map((x) => box(w / sleepers.length - 0.12, 1.5, 0.3, "sand", x, -l / 2 + 0.12, 1.85, 0.13)),
    box(w - 0.1, 0.95, l - 0.3, "linen", 0, 0.05, 0.95, 0.25),
    box(w + 0.16, 0.75, l * 0.62, "linen", 0, l * 0.18, top - 0.62, 0.22), // the duvet hangs over the sides
    box(w + 0.18, 0.2, 0.7, "pillow", 0, -l * 0.12, top - 0.02, 0.1), // and is folded back at the top
    box(w + 0.24, 0.78, 1.7, throwColor, 0, l * 0.26, top - 0.6, 0.2),
    ...sleepers.flatMap((x) => [
      cushion(w / sleepers.length - 0.35, 0.62, 1.35, "pillow", x, -l / 2 + 1.05, top - 0.05, [0.35, 0, 0]),
      cushion(1.25, 0.5, 1.05, throwColor, x * 0.8, -l / 2 + 1.75, top + 0.02, [0.6, x * 0.05, 0]),
    ]),
  ];
}

const chair = () => [
  ...legs(1.15, 1.15, 1.45, "oak", 0.08), box(1.4, 0.14, 1.4, "oak", 0, 0, 1.4, 0.06), cushion(1.25, 0.25, 1.25, "sand", 0, 0, 1.5),
  ...[-0.6, 0.6].map((x) => box(0.13, 1.8, 0.13, "oak", x, -0.62, 1.45, 0.05)), box(1.3, 0.3, 0.12, "oak", 0, -0.62, 2.95, 0.05),
  ...[-0.3, 0, 0.3].map((x) => box(0.14, 1.4, 0.07, "oak", x, -0.62, 1.6, 0.03)),
];

const drawers = (w, h, d, name, front, n, x = 0, z = 0) => [
  box(w, h - 0.25, d - 0.1, name, x, z - 0.05, 0.25, 0.04), box(w - 0.1, 0.25, d - 0.35, "black", x, z - 0.1, 0, 0.01),
  ...Array.from({ length: n }, (_, i) => {
    const fw = w / n, fx = x - w / 2 + fw * (i + 0.5);
    return [box(fw - 0.08, h - 0.36, 0.08, front, fx, z + d / 2 - 0.08, 0.31, 0.03), box(0.05, 0.55, 0.06, "chrome", fx + (i % 2 ? -1 : 1) * (fw / 2 - 0.2), z + d / 2, h - 1.05, 0.02)];
  }).flat(),
];

const ITEMS = {
  bed: () => bed(5, 6.7, 2, "navy"),
  "twin-bed": () => bed(3.3, 6.4, 1, "mustard"),
  nightstand: () => nightstand(0, 0),
  desk: () => [
    box(5.4, 0.16, 2.4, "oak", 0, 0, 2.34, 0.05), ...drawers(1.4, 2.34, 2.1, "lacquer", "lacquer", 1, 1.85), ...[-0.95, 0.95].map((z) => box(0.14, 2.34, 0.14, "black", -2.5, z, 0, 0.03)),
    box(2.5, 1.45, 0.1, "black", -0.2, -0.55, 3.0, 0.04), box(2.36, 1.3, 0.04, "screen", -0.2, -0.49, 3.07, 0.01), box(0.16, 0.6, 0.12, "steel", -0.2, -0.62, 2.5, 0.03), box(0.9, 0.05, 0.6, "steel", -0.2, -0.6, 2.5, 0.02),
    box(1.5, 0.07, 0.5, "lacquer", -0.2, 0.4, 2.5, 0.03), box(0.24, 0.09, 0.36, "lacquer", 0.95, 0.42, 2.5, 0.04), ...tableLamp(2.2, -0.6, 2.5), ...books(1.9, 0.5, 2.5),
    // the chair
    ...around(5, (a) => [box(0.95, 0.12, 0.16, "chrome", -0.2 + cos(a) * 0.48, 2.7 + sin(a) * 0.48, 0.2, 0.05, [0, -a, 0]), ball(0.12, "rubber", -0.2 + cos(a) * 0.92, 2.7 + sin(a) * 0.92, 0)]),
    tube(0.1, 0.1, 1.2, "chrome", -0.2, 2.7, 0.3), box(1.75, 0.35, 1.7, "charcoal", -0.2, 2.7, 1.45, 0.16),
    box(1.65, 2.1, 0.3, "charcoal", -0.2, 3.6, 1.9, 0.14, [0.12, 0, 0]), ...[-1.15, 0.75].flatMap((x) => [box(0.2, 0.12, 1.1, "black", x, 2.85, 2.35, 0.05), box(0.1, 0.8, 0.12, "black", x, 3, 1.6, 0.03)]),
  ],
  "sofa-set": () => [
    box(9.4, 0.07, 7.2, "rugedge", 0, 0, 0.01, 0.03), box(8.7, 0.09, 6.5, "rug", 0, 0, 0.01, 0.03), ...[-1, 1].map((s) => box(8.1, 0.1, 0.12, "rugedge", 0, s * 2.85, 0.01, 0.02)), ...[-1, 1].map((s) => box(0.12, 0.1, 5.8, "rugedge", s * 4, 0, 0.01, 0.02)),
    ...sofa(0, 3.9),
    box(3.6, 0.16, 2, "oak", 0, -0.1, 1.25, 0.06), box(3.2, 0.1, 1.6, "oak", 0, -0.1, 0.45, 0.04), ...legs(3.2, 1.6, 1.3, "black", 0.07).map((m) => { m.position.z -= 0.1; return m; }),
    ...books(-0.9, 0, 1.41), ...vase(0.9, -0.2, 1.41),
  ],
  "fireplace-console": () => [
    ...drawers(3.7, 2.4, 1.5, "oak", "lacquer", 3, -3.75), ...drawers(3.7, 2.4, 1.5, "oak", "lacquer", 3, 3.75),
    box(1.1, 3.6, 1.6, "stone", -1.4, 0, 0, 0.04), box(1.1, 3.6, 1.6, "stone", 1.4, 0, 0, 0.04), box(3.9, 1.3, 1.6, "stone", 0, 0, 2.3, 0.04), box(2, 2.4, 0.2, "black", 0, -0.6, 0, 0.02), box(2.2, 0.3, 1.7, "stone", 0, 0.05, 0, 0.04),
    box(11.5, 0.2, 1.9, "walnut", 0, 0.05, 3.55, 0.05),
    ...[-0.3, 0.3].map((z) => tube(0.13, 0.13, 1.4, "walnut", 0, z, -0.2, [0, z * 0.6, PI / 2])),
    ...[[-0.5, 0.75], [-0.2, 1.15], [0.12, 1.35], [0.42, 0.9]].map(([x, h]) => lathe([[0, 0], [0.17, h * 0.2], [0.13, h * 0.5], [0, h]], "flame", x, 0.25, 0.5)),
    ...vase(-4.4, 0, 3.75, "#5b86a8"), ...books(-3, 0, 3.75), ...vase(4.3, 0, 3.75), ...[2.8, 3.2].map((x, i) => tube(0.12, 0.12, 0.6 - i * 0.2, "pillow", x, 0, 3.75)),
  ],
  sectional: () => { // an L: along the right side and the bottom
    const parts = [];
    parts.push(
      ...legs(6.6, 8.4, 0.3, "walnut", 0.1).slice(1), box(3, 0.85, 9.2, "sage", 2.2, 0, 0.25, 0.16), box(7.4, 0.85, 3, "sage", 0, 3.1, 0.25, 0.16),
      box(0.8, 2.1, 9.2, "sage", 3.3, 0, 0.6, 0.26), box(7.4, 2.1, 0.8, "sage", 0, 4.2, 0.6, 0.26), box(3, 1.7, 0.7, "sage", 2.2, -4.35, 0.3, 0.25), box(0.7, 1.7, 3, "sage", -3.4, 3.1, 0.3, 0.25),
      ...[-2.9, -0.7, 1.4].map((z) => box(2.3, 0.6, 2.1, "quilt", 1.8, z, 1, 0.2)), box(2.3, 0.6, 2.2, "quilt", 1.8, 2.75, 1, 0.2), ...[-2, 0].map((x) => box(1.95, 0.6, 2.2, "quilt", x - 0.1, 2.75, 1, 0.2)),
      box(0.95, 0.55, 6.6, "quilt", 3.25, -0.5, 2.25, 0.2), box(6, 0.55, 0.95, "quilt", 0, 4.15, 2.25, 0.2),
      ...[["mustard", 2.6, 0.2, -PI / 2], ["coral", 2.6, 1.7, -PI / 2], ["cherry", 2.5, 3, -2.3], ["coral", 1.1, 3.45, PI], ["mustard", -0.4, 3.5, PI]].map(([name, x, z, face]) => placed([cushion(1.45, 0.55, 1.45, name, 0, 0, 1.75, [1.15, 0, 0])], x, z, (-face * 180) / PI)),
    );
    return parts;
  },
  armchair: () => [placed([
    ...legs(3, 2.4, 0.35, "walnut", 0.1), box(3.7, 0.85, 3, "moss", 0, 0, 0.3, 0.18), box(3.7, 2.2, 0.85, "moss", 0, 1.1, 0.6, 0.3), ...[-1.55, 1.55].map((x) => box(0.8, 1.75, 3, "moss", x, 0, 0.3, 0.28)), box(2.3, 0.6, 2.2, "moss", 0, -0.35, 1, 0.2),
  ], 0, 0, 180)],
  "wing-chair": () => [
    ...legs(1.9, 1.8, 0.7, "walnut", 0.09), box(2.4, 0.7, 2.3, "linen", 0, 0, 0.65, 0.15), box(1.8, 0.4, 1.9, "pillow", 0, 0.2, 1.3, 0.16), box(2.3, 2.7, 0.5, "linen", 0, -0.95, 1.15, 0.22, [-0.1, 0, 0]),
    ...[-1.15, 1.15].flatMap((x) => [box(0.38, 1.15, 2, "linen", x, 0.1, 0.8, 0.17), box(0.3, 1.5, 0.9, "linen", x, -0.6, 2, 0.14)]),
  ],
  basket: () => [box(2, 1.1, 1.2, "cherry", 0, 0, 0, 0.08), ...[0.25, 0.75].map((y) => box(2.03, 0.05, 1.23, "wine", 0, 0, y, 0.01)), ...[-0.6, 0, 0.6].map((x) => box(0.05, 1.05, 1.23, "wine", x, 0, 0.03, 0.01)), box(1.8, 0.05, 1, "charcoal", 0, 0, 1.08, 0.02)],
  "cube-shelf": () => {
    const cell = 1.27, wide = cell * 4, rand = dice(5), inside = ["wicker", "wicker", "", "walnut", "", "toys", "toys", "wicker", "linen", "wicker", "wicker", "#f0cf3a"], parts = [box(wide, 3.8, 0.08, "lacquer", 0, -0.6, 0.45, 0.01)];
    for (let i = 0; i <= 4; i++) parts.push(box(0.12, 3.85, 1.3, "lacquer", (i / 4 - 0.5) * wide, 0, 0.42, 0.02));
    for (let i = 0; i <= 3; i++) parts.push(box(wide + 0.12, 0.12, 1.3, "lacquer", 0, 0, 0.4 + i * cell, 0.02));
    parts.push(...legs(wide - 0.3, 1, 0.42, "lacquer", 0.09));
    inside.forEach((name, i) => {
      const x = ((i % 4) - 1.5) * cell, y = 0.53 + (2 - Math.floor(i / 4)) * cell;
      if (name === "toys") parts.push(box(0.5, 0.45, 0.5, "#4fa9d6", x - 0.2, 0.1, y, 0.08), box(0.4, 0.3, 0.4, "#f0cf3a", x + 0.3, 0.1, y, 0.08), ball(0.17, "#e4573d", x - 0.2, 0.1, y + 0.42));
      else if (name) parts.push(box(1, 0.9, 1.05, name, x, 0.05, y, 0.07), box(0.34, 0.1, 0.05, "black", x, 0.58, y + 0.62, 0.02));
      else parts.push(...books(x, 0, y), ball(0.2, "#d8b48a", x + 0.1, 0, y + 0.26));
    });
    const top = 4.33;
    parts.push(ball(0.45, "shadelit", -1.9, 0, top), ...vase(-1.1, 0, top, "glass"), box(0.35, 0.5, 0.06, "walnut", -0.2, 0, top, 0.02), tube(0.2, 0.2, 0.08, "brass", 0.4, 0, top + 0.1, [PI / 2, 0, 0]), lathe([[0, 0], [0.32, 0], [0.42, 0.35], [0.33, 0.62], [0, 0.55]], "wicker", 1.3, 0, top));
    parts.push(...around(14, (a) => ball(0.13, "leaf", 1.5 + cos(a) * (0.25 + rand() * 0.45), sin(a) * 0.4, top + 0.35 + rand() * 0.4, 0.6)));
    return parts;
  },
  fig: () => {
    const rand = dice(23);
    return [
      tube(0.62, 0.5, 1.25, "ceramic"), tube(0.55, 0.55, 0.04, "soil", 0, 0, 1.23), bend([[0, 1.2, 0], [0.08, 2.6, 0.04], [-0.05, 4, 0], [0.05, 5.6, 0]], 0.06, "#8a6b48"),
      ...around(26, (a, i) => {
        const leaf = cut([[0, 0], [0.18, 0.2], [0.24, 0.5], [0.34, 0.8], [0.22, 1.1], [0, 1.18], [-0.22, 1.1], [-0.34, 0.8], [-0.24, 0.5], [-0.18, 0.2]], 0.03, "leaf", 0, 0, 2.7 + (i / 26) * 2.9, undefined, 0.01);
        leaf.rotation.set(1.15 - (i / 26) * 0.75 + rand() * 0.2, a * 9.9, 0, "YXZ");
        return [leaf];
      }),
    ];
  },
  "christmas-tree": () => {
    const rand = dice(31), parts = [tube(0.12, 0.15, 0.9, "#6b4a30"), lathe([[0, 0], [1.3, 0], [1.2, 0.12], [0.5, 0.28], [0, 0.3]], "linen")];
    for (let k = 0; k < 9; k++) {
      const y = 0.75 + k * 0.58, r = 1.5 * (1 - k / 9.6);
      parts.push(tube(r * 0.25, r * 0.75, 0.75, "pine", 0, 0, y), ...around(Math.max(6, 15 - k), (a) => {
        const twig = tube(0.02, r * 0.17 + 0.05, r * 0.75, "pine", cos(a + k) * r * 0.62, sin(a + k) * r * 0.62, y - 0.05);
        twig.rotation.set(1.95, PI / 2 - a - k, 0, "YXZ");
        return [twig];
      }));
      parts.push(...around(Math.max(4, 11 - k), (a) => { const at = a + rand(), out = r * (0.8 + rand() * 0.2); return [ball(0.055, "bulb", cos(at) * out, sin(at) * out, y + rand() * 0.35)]; }));
    }
    parts.push(ball(0.13, "bulb", 0, 0, 5.95));
    return parts;
  },
  "plant-stand": () => [
    ...legs(1.4, 1, 3.9, "black", 0.05), ...[0.6, 1.9, 3.2].map((y) => box(1.6, 0.08, 1.2, "black", 0, 0, y, 0.02)),
    ...[[-0.3, 0.68], [0.3, 1.98], [-0.2, 3.28]].flatMap(([x, y], k) => [tube(0.32, 0.25, 0.5, k % 2 ? "clay" : "ceramic", x, 0, y), ...tuft(x, 0, y + 0.45, 0.75, 12, 50 + k)]),
  ],
  "plant-table": () => [box(1.5, 0.12, 1.5, "lacquer", 0, 0, 1.65, 0.04), ...legs(1.2, 1.2, 1.65, "lacquer", 0.08), tube(0.34, 0.27, 0.55, "ceramic", -0.3, 0.1, 1.77), ...tuft(-0.3, 0.1, 2.25, 0.8, 14, 61), tube(0.27, 0.22, 0.6, "mustard", 0.35, -0.25, 1.77), ...tuft(0.35, -0.25, 2.3, 1.1, 12, 62)],
  "patch-rug": () => [box(8, 0.14, 9.8, "patchwork", 0, 0, 0.01, 0.06)],
  couch: () => [placed(sofa(0, 0, "taupe", "camel", ["linen", "linen"]), 0, 0, 180)],
  "end-table": () => [
    box(2.1, 0.12, 1.7, "oak", 0, 0, 1.75, 0.03), box(2.1, 0.12, 1.7, "oak", 0, 0, 0.2, 0.03), box(1.3, 0.1, 1.6, "oak", -0.35, 0, 0.95, 0.02), ...[-1, 0.32, 1].map((x) => box(0.1, 1.6, 1.65, "oak", x, 0, 0.2, 0.02)),
    lathe([[0, 0], [0.3, 0], [0.46, 0.35], [0.48, 0.7], [0.36, 1.1], [0.22, 1.25], [0, 1.25]], "wicker", -0.55, -0.1, 1.87), lathe([[0, 0], [0.22, 0], [0.38, 0.25], [0.3, 0.5], [0.1, 0.6], [0, 0.6]], "walnut", 0.6, 0.1, 1.87), ...books(-0.4, 0.1, 0.32),
  ],
  "arc-lamp": () => [
    tube(0.5, 0.55, 0.12, "chrome"), bend([[0, 0.1, 0], [0, 3, 0], [0.25, 5, 0.25], [1, 5.9, 0.9], [1.7, 5.6, 1.5], [1.75, 5.2, 1.55]], 0.045, "chrome"),
    tube(0.6, 0.6, 0.75, "shade", 1.75, 1.55, 4.45), ...[4.42, 5.17].map((y) => tube(0.62, 0.62, 0.05, "chrome", 1.75, 1.55, y)),
  ],
  "area-rug": () => [box(11, 0.08, 7.6, "mottled", 0, 0, 0.01, 0.03)],
  mat: () => [box(4.2, 0.07, 2.4, "mat", 0, 0, 0.01, 0.03)],
  ottoman: () => [box(3.1, 1.25, 3, "biscuit", 0, 0, 0.12, 0.2), ...legs(2.4, 2.3, 0.2, "black", 0.1)],
  "play-couch": () => [
    ...[0, 0.56].map((y) => box(5, 0.55, 2.5, "emerald", 0, 0, 0.02 + y, 0.12)), box(4.9, 0.42, 2.4, "emerald", 0.05, 0, 1.13, 0.12), box(2.1, 0.6, 1.3, "emerald", 1.3, 1.95, 0.02, 0.12),
    cushion(1.5, 0.5, 1.1, "linen", -0.9, -0.2, 1.52),
  ],
  "kids-table": () => [
    box(2.5, 0.12, 1.7, "lacquer", 0, 0, 1.55, 0.05), ...legs(2.1, 1.3, 1.55, "lacquer", 0.1), box(0.9, 0.03, 0.65, "#7fb6e0", -0.4, 0, 1.68, 0.01, [0, 0.3, 0]), box(0.6, 0.05, 0.4, "#f2c14e", 0.6, 0.2, 1.68, 0.01),
    placed([box(1, 0.1, 1, "lacquer", 0, 0, 0.9, 0.04), ...legs(0.8, 0.8, 0.9, "lacquer", 0.07), box(1, 1.05, 0.1, "lacquer", 0, -0.45, 0.95, 0.06)], -1.75, 0.3, 270),
  ],
  tent: () => {
    const flap = [[-0.55, 0], [0.55, 0], [0.4, 1.4], [0, 2.1], [-0.4, 1.4]];
    return [
      tube(1.7, 1.7, 2.6, "space"), lathe([[1.92, 2.45], [1.95, 2.6], [1.1, 3.3], [0.45, 4], [0, 4.6]], "tentroof"), lathe([[1.93, 2.4], [1.97, 2.44], [1.97, 2.52], [1.93, 2.56]], "#f2c14e"),
      cut(flap, 0.12, "#0f1736", 0, 1.68, 0.05, undefined, 0.03), ...[-1, 1].map((s) => bend([[s * 0.6, 0.05, 1.68], [s * 0.45, 1.45, 1.72], [0, 2.2, 1.76]], 0.045, "#f2c14e")), ball(0.12, "#f2c14e", 0, 0, 4.55),
    ];
  },
  "play-center": () => { // a baby's activity jumper
    const colors = ["#f2c14e", "#e4573d", "#4fb3d9", "#7cc18a", "#f08bb0", "#f2903c"];
    return [
      lathe([[1.35, 0], [1.6, 0], [1.6, 0.12], [1.35, 0.12], [1.35, 0]], "#57b8d9"),
      ...around(3, (a, i) => [bend([[cos(a) * 1.5, 0.1, sin(a) * 1.5], [cos(a) * 1.55, 1.4, sin(a) * 1.55], [cos(a) * 1.25, 2.5, sin(a) * 1.25], [cos(a) * 0.95, 2.1, sin(a) * 0.95]], 0.09, "trim"), ball(0.24, colors[i], cos(a) * 1.25, sin(a) * 1.25, 2.4)]),
      lathe([[0.5, 1.25], [0.62, 1.4], [1.15, 1.42], [1.2, 1.3], [1.05, 1.18], [0.5, 1.2]], "#8fd0e6"), lathe([[0, 0.7], [0.4, 0.8], [0.55, 1.3], [0.45, 1.3], [0, 0.85]], "#f2903c"),
      ...around(6, (a, i) => [ball(0.17, colors[i], cos(a + 0.5) * 0.9, sin(a + 0.5) * 0.9, 1.42), tube(0.03, 0.03, 0.35, "trim", cos(a) * 0.9, sin(a) * 0.9, 1.4), ball(0.11, colors[(i + 3) % 6], cos(a) * 0.9, sin(a) * 0.9, 1.72)]),
    ];
  },
  tree: () => {
    const rand = dice(77);
    return [
      lathe([[0, 0], [0.5, 0], [0.68, 1.1], [0.74, 1.1], [0.74, 1.22], [0.6, 1.22], [0.58, 1.02], [0, 1.02]], "ceramic"), tube(0.58, 0.56, 0.08, "soil", 0, 0, 1),
      ...[[-0.15, 0, 4.9], [0.2, 0.12, 3.9], [0.02, -0.2, 3]].flatMap(([x, z, high], k) => [tube(0.06, 0.08, high - 1, "#8a6b48", x, z, 1), ...around(16, (a, i) => {
        const long = 1.1 + rand() * 0.6, leaf = cut([[0, 0], [0.1, 0.3], [0.13, 0.6], [0.07, 1], [0, 1.2], [-0.07, 1], [-0.13, 0.6], [-0.1, 0.3]].map(([p, q]) => [p, q * long]), 0.03, "leaf", x, z, high - 0.15 - (i % 4) * 0.22, undefined, 0.01);
        leaf.rotation.set(0.35 + (i % 4) * 0.4, a * 2.3 + k, 0, "YXZ");
        return [leaf];
      })]),
    ];
  },
  plant: () => {
    const rand = dice(41);
    return [
      lathe([[0, 0], [0.5, 0], [0.72, 1.15], [0.8, 1.15], [0.8, 1.3], [0.66, 1.3], [0.62, 1.1], [0, 1.1]], "ceramic"), tube(0.62, 0.6, 0.08, "soil", 0, 0, 1.08),
      ...around(17, (a, i) => {
        const long = 1.5 + rand() * 1.1, lean = 0.3 + (i % 3) * 0.28 + rand() * 0.15, leaf = cut([[0, 0], [0.16, 0.3], [0.2, 0.65], [0.12, 1], [0, 1.25], [-0.12, 1], [-0.2, 0.65], [-0.16, 0.3]].map(([x, y]) => [x, y * long * 0.8]), 0.03, "leaf", 0, 0, 0, undefined, 0.01);
        leaf.rotation.set(lean, a * 2.4, 0, "YXZ");
        leaf.position.y = 1.1;
        return [leaf];
      }),
    ];
  },
};

/** A bunch of bending leaves. */
function tuft(x, z, y, long, n, seed) {
  const rand = dice(seed);
  return around(n, (a, i) => {
    const l = long * (0.7 + rand() * 0.5), leaf = cut([[0, 0], [0.1, 0.3], [0.13, 0.6], [0, 1], [-0.13, 0.6], [-0.1, 0.3]].map(([p, q]) => [p, q * l]), 0.03, "leaf", x, z, y, undefined, 0.01);
    leaf.rotation.set(0.3 + (i % 3) * 0.45, a * 2.4, 0, "YXZ");
    return [leaf];
  });
}

/** Built-in shelves with a stone fireplace in the middle, `w` wide. Cut off at `low` when the wall behind them is. */
function fireplaceWall(high, w = 13) {
  const side = (w - 4.4) / 2, rand = dice(19), low = high < 5, toys = ["#d9d2c3", "#c4573f", "#7fa8b8", "#e8c07a", "#f1ede4", "#8d99ad"];
  const wing = (x) => {
    const parts = [
      ...drawers(side, 2.3, 1.7, "forest", "forest", 3, x, 0.1), box(side + 0.05, 0.14, 1.85, "oak", x, 0.12, 2.3, 0.04),
      box(side, high - 2.44, 0.12, "forestdark", x, -0.75, 2.44, 0.01), ...[-1, 1].map((s) => box(0.16, high - 2.44, 1.1, "forest", x + (s * (side - 0.16)) / 2, -0.25, 2.44, 0.02)),
    ];
    for (let y = 3.45; y < high - 0.6; y += 0.95) parts.push(box(side - 0.3, 0.1, 1, "forest", x, -0.25, y, 0.02));
    for (let y = 2.44; y < high - 1; y += y < 3 ? 1.11 : 0.95) {
      for (let at = -side / 2 + 0.5; at < side / 2 - 0.4; at += 0.55 + rand() * 0.6) {
        const color = toys[Math.floor(rand() * 6)], kind = rand(), tall = 0.3 + rand() * 0.3;
        if (kind < 0.35) parts.push(box(0.45, tall, 0.06, "oak", x + at, -0.2, y, 0.02), box(0.35, tall - 0.1, 0.03, color, x + at, -0.16, y + 0.05, 0));
        else if (kind < 0.65) parts.push(...[0, 0.11, 0.22].map((s, i) => box(0.09, tall + i * 0.05, 0.4, toys[(i * 2 + Math.floor(at + 9)) % 6], x + at + s - 0.1, -0.25, y, 0.01)));
        else parts.push(lathe([[0, 0], [0.12, 0], [0.17, tall * 0.5], [0.07, tall * 0.85], [0.09, tall]], color, x + at, -0.2, y));
      }
    }
    if (!low) parts.push(box(side, 0.35, 1.2, "forest", x, -0.2, high - 0.35, 0.03));
    return parts;
  };
  const parts = [
    ...[-1, 1].flatMap((s) => [...wing(s * (2.2 + side / 2)), box(0.95, 2.85, 1.7, "ledger", s * 1.72, 0.05, 0.3, 0.04)]),
    box(4.6, 0.45, 2.9, "ledger", 0, 0.65, 0, 0.05), box(2.6, 0.85, 1.7, "ledger", 0, 0.05, 2.3, 0.03), box(2.5, 1.9, 0.2, "gloss", 0, -0.5, 0.43, 0.02),
    ...[box(2.5, 0.12, 0.1, "black", 0, 0.75, 2.2, 0.02), box(2.5, 0.12, 0.1, "black", 0, 0.75, 0.46, 0.02)], ...[-1.2, 1.2].map((x) => box(0.12, 1.8, 0.1, "black", x, 0.75, 0.46, 0.02)),
    ...[[-0.45, 0.7], [-0.1, 1.05], [0.2, 1.15], [0.5, 0.75]].map(([x, h]) => lathe([[0, 0], [0.16, h * 0.2], [0.12, h * 0.5], [0, h]], "flame", x, 0.1, 0.6)),
    box(4.4, 0.2, 1.9, "forest", 0, 0.1, 3.15, 0.04),
  ];
  if (low) return parts;
  const y = 5.15, z = -0.6;
  const ring = (r, thick) => { const m = lathe([[r - thick, 0], [r, 0], [r, 0.06], [r - thick, 0.06], [r - thick, 0]], "steel", 0, z + 0.05, y); m.rotation.x = PI / 2; return m; };
  parts.push(
    box(4.4, high - 3.3, 0.15, "forest", 0, z - 0.1, 3.35, 0.02), box(4.4, 0.12, 1.1, "forest", 0, -0.25, high - 0.95, 0.02), box(4.4, 0.35, 1.2, "forest", 0, -0.2, high - 0.35, 0.03), ring(0.85, 0.08), ring(0.4, 0.05),
    ...around(12, (a) => { const m = box(0.06, 0.3, 0.05, "steel", cos(a) * 0.62, z + 0.08, y + sin(a) * 0.62 - 0.15, 0.01); m.rotation.z = a - PI / 2; return [m]; }),
    box(0.05, 0.42, 0.04, "steel", 0, z + 0.12, y, 0.01), box(0.36, 0.05, 0.04, "steel", 0.16, z + 0.12, y, 0.01),
    ...vase(1.5, 0.1, 3.35, "#e58fb0"), ...[-1.6, -1.2].map((x, i) => lathe([[0, 0], [0.13, 0], [0.09, 0.3], [0.13, 0.45], [0, 0.6 - i * 0.1]], "ceramic", x, 0.1, 3.35)),
  );
  return parts;
}
/** Pieces that belong to the wall behind them and are cut low together with it. */
const BUILT_IN = {
  "fireplace-wall": fireplaceWall,
  "hanging-shelf": (high) => (high < 5 ? [] : [ // a small board on two ropes
    box(1.6, 0.08, 0.55, "oak", 0, 0.1, 4.3, 0.02), ...[-0.75, 0.75].flatMap((x) => [-0.1, 0.3].map((z) => bend([[x, 4.35, z], [x / 2, 5.1, z / 2 - 0.05], [0, 5.85, -0.1]], 0.025, "linen"))),
    lathe([[0, 0], [0.12, 0], [0.17, 0.2], [0.08, 0.36], [0, 0.36]], "ceramic", -0.4, 0.1, 4.38), ball(0.13, "leaf", 0.1, 0.1, 4.38), box(0.3, 0.35, 0.08, "walnut", 0.45, 0.1, 4.38, 0.02),
  ]),
};

function sofa(x, z, body = "sofa", seat = "sofaseat", pillows = ["mustard", "linen"]) {
  return [
    ...legs(6.4, 2.4, 0.35, "walnut", 0.1).map((m) => { m.position.x += x; m.position.z += z; return m; }),
    box(7, 0.8, 3, body, x, z, 0.3, 0.18), box(7, 2.1, 0.8, body, x, z + 1.15, 0.6, 0.28), ...[-3.35, 3.35].map((s) => box(0.75, 1.7, 3.05, body, x + s, z, 0.3, 0.26)),
    ...[-1.98, 0, 1.98].flatMap((s) => [box(1.95, 0.55, 2.2, seat, x + s, z - 0.35, 1.0, 0.2), box(1.9, 1.25, 0.6, seat, x + s, z + 0.6, 1.5, 0.26, [0.16, 0, 0])]),
    cushion(1.3, 0.55, 1.3, pillows[0], x - 2.4, z + 0.05, 1.75, [-1.15, 0.35, 0]), cushion(1.3, 0.55, 1.3, pillows[1], x + 2.4, z + 0.05, 1.75, [-1.15, -0.35, 0]),
  ];
}

const dining = () => [
  box(5.6, 0.2, 3.2, "oak", 0, 0, 2.3, 0.09), ...legs(4.9, 2.5, 2.35, "oak", 0.15), box(1.1, 0.03, 3.3, "wine", 0, 0, 2.49, 0.01),
  ...[[-1.5, -0.95], [1.5, -0.95], [-1.5, 0.95], [1.5, 0.95]].flatMap(([x, z]) => [lathe([[0, 0], [0.3, 0], [0.44, 0.06], [0.42, 0.07], [0.28, 0.03], [0, 0.03]], "ceramic", x, z, 2.5), lathe([[0, 0], [0.12, 0], [0.02, 0.03], [0.02, 0.2], [0.12, 0.3], [0.11, 0.45]], "chrome", x + 0.5, z * 0.6, 2.5)]),
  ...vase(0, 0, 2.52),
  placed(chair(), -1.5, -2.1), placed(chair(), 1.5, -2.1), placed(chair(), -1.5, 2.1, 180), placed(chair(), 1.5, 2.1, 180),
];

function counter(length, x, z, turn, top) {
  const n = Math.max(2, Math.round(length / 1.6));
  return placed([...drawers(length, 2.85, 2, "lacquer", "greige", n), box(length + 0.1, 0.16, 2.12, top, 0, 0.02, 2.85, 0.04)], x, z, turn);
}
function kitchen(w, d) {
  const long = d - 5.2, left = -w / 2 + 1.25, mid = 1.1, right = w / 2 - 1.3, short = d - 7.5;
  return [
    counter(long, left, mid, 270, "marble"), counter(short, right, -1, 90, "marble"),
    // fridge
    box(2.4, 5.6, 2.5, "steel", left + 0.1, -d / 2 + 1.9, 0.1, 0.1), box(0.03, 5.4, 0.04, "black", left + 1.31, -d / 2 + 1.9, 0.2, 0), ...[-0.2, 0.2].map((z) => box(0.1, 2.4, 0.08, "chrome", left + 1.42, -d / 2 + 1.9 + z, 2.4, 0.04)),
    // stove with its oven
    box(1.8, 0.06, 2.3, "gloss", left, mid - long / 5, 3, 0.02), ...[[-0.42, -0.55], [0.42, -0.55], [-0.42, 0.55], [0.42, 0.55]].map(([a, b]) => lathe([[0.2, 0], [0.33, 0], [0.33, 0.05], [0.2, 0.05]], "steel", left + a, mid - long / 5 + b, 3.06)),
    box(0.08, 1.9, 2.2, "gloss", left + 1.02, mid - long / 5, 0.55, 0.03), box(0.1, 0.08, 1.8, "chrome", left + 1.12, mid - long / 5, 2.2, 0.03),
    lathe([[0, 0], [0.32, 0], [0.34, 0.4], [0.31, 0.4], [0.3, 0.05], [0, 0.05]], "wine", left - 0.42, mid - long / 5 - 0.55, 3.12),
    // sink
    box(1.3, 0.05, 1.9, "chrome", left + 0.05, mid + long / 4, 2.99, 0.02), box(1.1, 0.03, 1.7, "steel", left + 0.05, mid + long / 4, 3.025, 0.01), tube(0.05, 0.06, 0.9, "chrome", left - 0.72, mid + long / 4, 3), box(0.7, 0.08, 0.08, "chrome", left - 0.42, mid + long / 4, 3.85, 0.03),
    // on the counters
    box(0.9, 0.08, 1.3, "oak", right, 0.6, 3.01, 0.03), ...around(3, (a) => ball(0.17, ["#e2852e", "#d8b13a", "#b9412f"][Math.round(a) % 3], right + cos(a) * 0.2, -1.6 + sin(a) * 0.2, 3.14)),
    lathe([[0, 0], [0.25, 0], [0.5, 0.25], [0.47, 0.25], [0.22, 0.04], [0, 0.04]], "ceramic", right, -1.6, 3.01), tube(0.2, 0.24, 0.6, "steel", right, -short / 2 + 0.2, 3.01),
  ];
}

function bath(w, d, flip) {
  const x = -w / 2 + 1.55, long = d - 0.6, side = flip ? -1 : 1, z = side * (d / 2 - 1.2), back = flip ? 0 : 180;
  return [
    ...[-1, 1].flatMap((s) => [box(0.28, 1.75, long, "ceramic", x + s * 1.05, 0, 0, 0.13), box(2.3, 1.75, 0.35, "ceramic", x, s * (long / 2 - 0.17), 0, 0.13)]), box(2, 1.15, long - 0.5, "water", x, 0, 0.1, 0.02),
    tube(0.05, 0.05, 0.6, "chrome", x, -side * (long / 2 - 0.15), 1.7), box(0.08, 0.08, 0.5, "chrome", x, -side * (long / 2 - 0.4), 2.25, 0.03),
    placed([ // toilet
      box(1.35, 1.3, 0.6, "ceramic", 0, -0.75, 1.25, 0.12), box(1.42, 0.12, 0.68, "ceramic", 0, -0.75, 2.55, 0.05), tube(0.05, 0.05, 0.06, "chrome", 0, -0.75, 2.66),
      stretched(lathe([[0, 0], [0.42, 0], [0.36, 0.5], [0.62, 1.15], [0.66, 1.3], [0, 1.3]], "ceramic", 0, 0.15), 1.3), stretched(tube(0.68, 0.68, 0.1, "trim", 0, 0.15, 1.3), 1.3),
    ], -0.1, z, back),
    placed([ // washbasin
      ...drawers(2.6, 2.5, 1.7, "oak", "oak", 2), box(2.75, 0.14, 1.85, "quartz", 0, 0, 2.5, 0.04), lathe([[0, 0.05], [0.3, 0.05], [0.62, 0.38], [0.66, 0.38], [0.35, 0], [0, 0]], "ceramic", 0, 0.1, 2.64),
      tube(0.05, 0.06, 0.75, "chrome", 0, -0.65, 2.6), box(0.08, 0.08, 0.5, "chrome", 0, -0.42, 3.28, 0.03),
    ], w / 2 - 1.75, side * (d / 2 - 1.15), back),
    box(2.4, 0.08, 1.5, "pillow", x + 2.4, -side * 0.9, 0.01, 0.03, [0, PI / 2, 0]),
  ];
}
function stretched(mesh, by) {
  mesh.scale.z = by;
  return mesh;
}

function car() {
  const wheel = (x, z) => [
    tube(1.08, 1.08, 0.75, "rubber", x, z, 0.72, [0, 0, PI / 2]), tube(0.72, 0.72, 0.79, "steel", x, z, 0.7, [0, 0, PI / 2]), tube(0.16, 0.16, 0.84, "chrome", x, z, 0.68, [0, 0, PI / 2]),
    ...around(5, (a) => box(0.82, 0.2, 0.62, "black", x, z + sin(a + 0.6) * 0.42, 1 + cos(a + 0.6) * 0.42, 0.05, [a + 0.6, 0, 0])),
  ];
  const side = [0, -PI / 2, 0]; // outlines run front to back
  /** Rounds an outline toward nose, tail and roof, as car bodies are. */
  const shaped = (mesh, ends, from, lean) => {
    const { position } = mesh.geometry.attributes;
    for (let i = 0; i < position.count; i++) {
      const along = Math.abs(position.getX(i)) / 7.4, up = Math.max(0, position.getY(i) - from);
      position.setZ(i, position.getZ(i) * (1 - ends * along ** 5 - lean * up));
    }
    mesh.geometry.computeVertexNormals();
    return mesh;
  };
  return [
    shaped(cut([[-7, 0.9], [-7.3, 1.3], [-7.3, 1.9], [-6.8, 2.25], [-5.8, 2.5], [-4.6, 2.7], [-3.4, 2.85], [0, 2.95], [4, 3], [6.3, 3], [7, 2.8], [7.3, 2.1], [7.2, 1.3], [6.9, 0.9]], 5.9, "carpaint", 0, 0, 0, side, 0.28), 0.16, 2, 0.05),
    shaped(cut([[-3.7, 2.8], [-2.6, 3.65], [-1.4, 4.4], [0.4, 4.75], [2.2, 4.75], [3.8, 4.45], [5, 3.75], [6, 2.9]], 5.3, "gloss", 0, 0, 0, side, 0.2), 0.3, 2.9, 0.1),
    shaped(cut([[-1.35, 4.45], [0.4, 4.82], [2.2, 4.82], [3.8, 4.48]], 4.9, "carpaint", 0, 0, 0.04, side, 0.12), 0.1, 2.9, 0.1),
    ...[-1, 1].flatMap((s) => [
      box(0.08, 1.7, 0.2, "carpaint", s * 2.6, 1.1, 2.9, 0.03), box(0.6, 0.35, 0.4, "carpaint", s * 3.1, -2.4, 3, 0.12), box(0.05, 0.1, 0.7, "chrome", s * 2.96, 0.2, 2.45, 0.02), box(0.05, 0.1, 0.7, "chrome", s * 2.96, 3, 2.45, 0.02),
      box(1.2, 0.32, 0.3, "headlight", s * 1.75, -7.45, 1.75, 0.12, [0, s * -0.12, 0]), box(1.1, 0.35, 0.25, "taillight", s * 1.75, 7.45, 2, 0.08), ...wheel(s * 2.68, -4.5), ...wheel(s * 2.68, 4.5),
    ]),
    box(2.2, 0.45, 0.15, "black", 0, -7.56, 1.2, 0.05), box(1.4, 0.45, 0.06, "trim", 0, 7.58, 1.3, 0.02), box(5.4, 0.4, 14, "black", 0, 0, 0.55, 0.1),
  ];
}

/** Clothes on a rail, or shelves of jars in a pantry. */
function closet(w, d, pantry) {
  const long = Math.max(w, d) - 0.7, deep = Math.min(w, d) - 0.8, rand = dice(round100(w, d)), parts = [];
  if (pantry) {
    for (const y of [0.9, 1.9, 2.9]) {
      parts.push(box(long, 0.08, deep * 0.6, "oak", 0, -deep * 0.2, y, 0.02));
      for (let x = -long / 2 + 0.3; x < long / 2 - 0.1; x += 0.42) parts.push(tube(0.15, 0.15, 0.3 + rand() * 0.3, ["#c4573f", "#d8b13a", "#5a8f5c", "lacquer", "#8a6a4a"][Math.floor(rand() * 5)], x, -deep * 0.15, y + 0.08));
    }
  } else {
    parts.push(tube(0.05, 0.05, long, "chrome", 0, 0, 3 - long / 2, [0, 0, PI / 2]));
    for (let x = -long / 2 + 0.25; x < long / 2 - 0.1; x += 0.24 + rand() * 0.12) {
      const h = 1.5 + rand() * 0.8;
      parts.push(box(0.15, h, Math.min(1.5, deep) * (0.8 + rand() * 0.2), ["#f1ede4", "#31476b", "#8c3b3a", "#6f8f86", "#d8b06a", "#4a4f5c", "#c9cfd8"][Math.floor(rand() * 7)], x, 0, 2.95 - h, 0.06));
    }
    for (let x = -long / 2 + 0.6; x < long / 2 - 0.3; x += 1.5) parts.push(box(0.9, 0.45, 0.8, "sand", x, 0, 0.02, 0.05));
  }
  return [placed(parts, 0, 0, w >= d ? 0 : 90)];
}
const round100 = (w, d) => Math.round(w * 100 + d * 10) + 7;

/** What a room gets when house.yaml does not list its furniture. `doorSide` is -1 when its door is in the upper half, 1 in the lower. */
function furniture(kind, w, d, doorSide) {
  if (kind === "bedroom") {
    const z = -d / 2 + 3.75, side = w > 9 ? [-3.5, 3.5].flatMap((x) => nightstand(x, -d / 2 + 0.95)) : [];
    return [placed(ITEMS.bed(), 0, z), ...side, box(7.6, 0.07, 4.2, "rugedge", 0, z + 2.2, 0.01, 0.03), box(7, 0.09, 3.6, "sand", 0, z + 2.2, 0.01, 0.03)];
  }
  if (kind === "office") return [placed(ITEMS.desk(), 0, -d / 2 + 1.7)];
  if (kind === "bath") return bath(w, d, doorSide > 0);
  if (kind === "living") return [placed(ITEMS["sofa-set"](), 0, d / 2 - 6.8)];
  if (kind === "dining") return dining();
  if (kind === "kitchen") return kitchen(w, d);
  if (kind === "garage") return car();
  if (kind === "closet" || kind === "pantry") return closet(w, d, kind === "pantry");
  return [];
}

/* ---------- Devices ---------- */
const sideTable = () => [tube(0.85, 0.85, 0.1, "oak", 0, 0, 1.75), tube(0.07, 0.07, 1.7, "black", 0, 0, 0.1), tube(0.5, 0.55, 0.08, "black", 0, 0, 0.05)];

function deviceModel(d) {
  const kind = d.kind || d.group, top = 1.85;
  const ring = lathe([[1.0, 0], [1.18, 0], [1.18, 0.07], [1.0, 0.07], [1.0, 0]], d.online ? "ring" : "ringoff", 0, 0, 0.1);
  if (kind === "vacuum") return [ring, tube(0.82, 0.86, 0.36, "black", 0, 0, 0.12), tube(0.8, 0.82, 0.04, "steel", 0, 0, 0.48), tube(0.3, 0.32, 0.16, "gloss", 0, -0.2, 0.5), box(0.3, 0.05, 0.12, "screen", 0, 0.35, 0.5, 0.02), box(1.2, 1, 0.4, "black", 0, -1.05, 0.05, 0.12)];
  if (kind === "thermostat") return [box(1.5, 1.02, 0.06, d.online ? "ring" : "ringoff", 0, -0.04, 2.05, 0.03), box(1.36, 0.88, 0.16, "trim", 0, 0.04, 2.12, 0.07), box(1.12, 0.64, 0.04, "screen", 0, 0.12, 2.24, 0.02)]; // on the wall at its back
  if (kind === "purifier" || kind === "air") {
    if (d.mac.startsWith("44:6f:f8")) { // Dyson: a tall loop on a drum
      return [ring, tube(0.42, 0.44, 1.35, "charcoal", 0, 0, 0.1), tube(0.43, 0.43, 0.1, "steel", 0, 0, 1.45),
        ...[-0.36, 0.36].map((x) => box(0.16, 2, 0.5, "steel", x, 0, 1.6, 0.08)), box(0.88, 0.2, 0.5, "steel", 0, 0, 3.55, 0.1), box(0.88, 0.2, 0.5, "steel", 0, 0, 1.52, 0.1)];
    }
    return [ring, box(1.3, 2.5, 0.85, "lacquer", 0, 0, 0.12, 0.16), ...Array.from({ length: 9 }, (_, i) => box(0.95, 0.06, 0.04, "steel", 0, 0.43, 0.5 + i * 0.14, 0.01)), box(0.8, 0.04, 0.4, "gloss", 0, 0, 2.61, 0.01), box(0.5, 0.05, 0.05, d.online ? "ring" : "ringoff", 0, 0.42, 2.1, 0.02)];
  }
  if (d.group === "network") return [ring, ...sideTable(), lathe([[0, 0], [0.42, 0], [0.46, 0.15], [0.4, 0.42], [0.2, 0.55], [0, 0.57]], "trim", 0, 0, top)];
  if (d.group === "speakers") return [ring, ...sideTable(), lathe([[0, 0], [0.4, 0], [0.44, 0.1], [0.38, 0.75], [0.3, 0.85], [0, 0.88]], "sofa", 0, 0, top), tube(0.28, 0.3, 0.03, "trim", 0, 0, top + 0.86)];
  if (d.group === "cameras") return [ring, ...sideTable(), box(0.55, 0.16, 0.55, "trim", 0, 0, top, 0.05), box(0.55, 0.6, 0.5, "trim", 0, 0, top + 0.22, 0.12), tube(0.17, 0.17, 0.08, "gloss", 0, 0.27, top + 0.48, [PI / 2, 0, 0])];
  if (d.group === "phones") return [ring, ...sideTable(), box(1, 0.06, 0.65, "black", 0, 0, top, 0.02)];
  if (d.group === "plugs" && /lamp|light/i.test(d.name)) {
    return [ring, tube(0.5, 0.55, 0.1, "black"), tube(0.05, 0.05, 4.3, "black", 0, 0, 0.1), tube(0.5, 0.8, 0.95, d.is_on ? "shadelit" : "shade", 0, 0, 4)];
  }
  if (d.group === "plugs") return [ring, ...sideTable(), box(0.6, 0.85, 0.4, "trim", 0, 0, top, 0.1), tube(0.1, 0.1, 0.05, d.is_on ? "ring" : "ringoff", 0, 0.2, top + 0.55, [PI / 2, 0, 0])];
  return [ring, ...sideTable(), box(0.75, 0.5, 0.6, "lacquer", 0, 0, top, 0.1)];
}

export { ITEMS, BUILT_IN, furniture, deviceModel };
