/* Shared parts for the paper pictures in paper/: outlines to cut, colored card to cut them from, faces, bows, stars and bubbles.
   An outline is a list of [x, y] points. Layers sit about 0.05 apart so each casts a soft shadow on the one behind. */
import { THREE, TAU, C, swell, part, ease, group } from "./routine-basics.js";

const { PI, sin, cos, max, min, hypot } = Math;
const THICK = 0.035;

/* ---------- Outlines ---------- */
/** A closed curve through the points. */
const smooth = (points, steps = 10) => points.flatMap((b, i) => {
  const n = points.length, a = points[(i + n - 1) % n], c = points[(i + 1) % n], d = points[(i + 2) % n];
  return [...Array(steps)].map((_, k) => {
    const t = k / steps;
    return [0, 1].map((j) => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t ** 3));
  });
});
const flip = (points) => points.map(([x, y]) => [-x, y]);
/** Complete a right half, given from top to bottom. */
const mirror = (half) => [...half, ...flip(half).reverse().filter(([x]) => x)];
const oval = (rx, ry = rx, n = rx < 0.12 ? 22 : 50) => [...Array(n)].map((_, i) => [cos((i / n) * TAU) * rx, sin((i / n) * TAU) * ry]);
const box = (w, h, r = 0.08) => [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]].flatMap(([sx, sy, q]) => [...Array(8)].map((_, i) => {
  const a = (q + i / 7) * (PI / 2);
  return [sx * (w / 2 - r) + cos(a) * r, sy * (h / 2 - r) + sin(a) * r];
}));
/** A band between two circles, from one angle to another. */
const arc = (r0, r1, from, to, n = 28) => [[r1, from, to], [r0, to, from]].flatMap(([r, a, b]) => [...Array(n + 1)].map((_, i) => [cos(a + ((b - a) * i) / n) * r, sin(a + ((b - a) * i) / n) * r]));
/** A strip of the given width along a line, with round ends. */
function strip(line, width, end = width) {
  const last = line.length - 1, wide = (i) => (width + ((end - width) * i) / last) / 2;
  const side = line.map((_, i) => { const a = line[max(0, i - 1)], b = line[min(last, i + 1)]; return Math.atan2(b[1] - a[1], b[0] - a[0]); });
  const at = (i, turn) => [line[i][0] + cos(side[i] + turn) * wide(i), line[i][1] + sin(side[i] + turn) * wide(i)];
  const cap = (i, from) => [1, 2, 3, 4, 5, 6].map((k) => at(i, from - (k * PI) / 7));
  return [...line.map((_, i) => at(i, PI / 2)), ...cap(last, PI / 2), ...line.map((_, i) => at(last - i, -PI / 2)), ...cap(0, -PI / 2)];
}
/** An open curve through the points, for strip(). */
const curve = (points, n = 25) => new THREE.SplineCurve(points.map((p) => new THREE.Vector2(...p))).getPoints(n).map(({ x, y }) => [x, y]);
const starry = (r, points = 5, dip = 0.52, turn = PI / 2) => [...Array(points * 2)].map((_, i) => { const a = turn + (i * PI) / points, d = i % 2 ? r * dip : r; return [cos(a) * d, sin(a) * d]; });

/* ---------- Card ---------- */
const pathOf = (points, Kind) => new Kind(points.filter(([x, y], i) => { const [a, b] = points[(i + 1) % points.length]; return hypot(x - a, y - b) > 1e-5; }).map((p) => new THREE.Vector2(...p)));

/** Cut an outline from colored card and lay it at height `z`. `holes` are outlines too. */
function cut(outline, color, z = 0, { x = 0, y = 0, turn = 0, scale = 1, holes = [], ...rest } = {}) {
  const shape = pathOf(outline, THREE.Shape);
  shape.holes = holes.map((h) => pathOf(h, THREE.Path));
  const m = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: THICK, bevelEnabled: false }), new THREE.MeshStandardMaterial({ color, roughness: 0.9, ...rest }));
  m.position.set(x, y, z);
  m.rotation.z = turn;
  m.scale.set(...(Array.isArray(scale) ? scale : [scale, scale]), 1);
  m.castShadow = m.receiveShadow = !rest.transparent;
  return m;
}

/* ---------- Shared little pieces ---------- */
const star = (r, color = C.yellow, z = 0, look = {}) => cut(starry(r), color, z, look);

const eye = (x, y, z, size = 1) => group([cut(oval(0.085, 0.115), C.ink, 0), cut(oval(0.032, 0.036), C.white, 0.045, { x: 0.025, y: 0.045 })], { pos: [x, y, z], scale: size });
const cheek = (x, y, z, size = 1, color = "#ff8fae") => cut(oval(0.1, 0.065), color, z, { x, y, scale: size });
/** `up` false turns the smile into a frown. */
const mouth = (x, y, z, size = 1, up = true) => cut(strip(arc(0.13, 0.13, -PI / 2 - 1.05, -PI / 2 + 1.05, 16).slice(0, 17).map(([a, b]) => [a, b + 0.08]), 0.042), C.ink, z, { x, y, turn: up ? 0 : PI, scale: size });
/** Bright eyes, rosy cheeks and a smile, unless the picture brings its own mouth. */
const face = (x, y, z, size = 1, smile = true) => group([
  ...[-1, 1].flatMap((s) => [eye(s * 0.27, 0.04, 0, 1), cheek(s * 0.46, -0.14, 0)]), ...(smile ? [mouth(0, -0.1, 0)] : []),
], { pos: [x, y, z], scale: size });

const bow = (size, color, x, y, z, turn = 0, knot = C.blush) => {
  const wing = [[0, 0], [0.13, 0.15], [0.29, 0.16], [0.31, -0.05], [0.24, -0.15], [0.12, -0.1]];
  return group([cut(smooth(wing), color), cut(smooth(flip(wing)), color), cut(oval(0.075, 0.085), knot, 0.05)], { pos: [x, y, z], rot: [0, 0, turn], scale: size });
};

/* ---------- Shows ---------- */
/** 0, then 1 between `b` and `c`, then 0 again: for a move that is made, held and undone. */
const hold = (p, a, b, c, d) => ease(part(p, a, b)) * (1 - ease(part(p, c, d)));

/** Several shows for one picture; the stage picks one at random on a tap, and the first plays when the page opens.
    Before every frame each piece goes back to how it was built, so a show only adds its own moves and must fade them out by p = 1.
    `settle(p, done, justDone)` is for pictures that look different once their step is done; it runs before every show. */
function shows(whole, list, settle = () => {}) {
  const rest = [];
  whole.traverse((n) => rest.push([n, n.position.clone(), n.rotation.clone(), n.scale.clone(), n.visible]));
  return {
    group: whole,
    shows: list.length,
    tick(p, done = false, justDone = false, show = 0) {
      rest.forEach(([n, position, rotation, scale, visible]) => {
        n.position.copy(position);
        n.rotation.copy(rotation);
        n.scale.copy(scale);
        n.visible = visible;
      });
      settle(p, done, justDone);
      if (p > 0 && p < 1) list[show](p);
    },
  };
}

/** Paper bubbles that swell, drift up and pop during the show; none at rest. */
function bubbles(spots, rise = 1.1) {
  const all = spots.map(([x, y, z, r]) => group([cut(oval(r, r, 30), "#d6f3ff"), cut(oval(r * 0.26, r * 0.2, 12), C.white, 0.04, { x: -r * 0.35, y: r * 0.4, turn: 0.6 })], { pos: [x, y, z] }));
  all.forEach((b) => { b.children.forEach((m) => { m.castShadow = false; }); b.visible = false; }); // light as air
  return {
    group: group(all),
    tick(p) {
      all.forEach((b, i) => {
        const from = (i / all.length) * 0.5, q = part(p, from, from + 0.5);
        b.visible = q > 0 && q < 1;
        b.scale.setScalar(max(0.001, min(1, q * 5) * (q > 0.92 ? 1.25 : 1)));
        b.position.set(spots[i][0] + sin(q * 7 + i) * 0.1, spots[i][1] + q * rise, spots[i][2]);
      });
    },
  };
}

export {
  THREE, TAU, C, swell, part, ease, group, smooth, flip, mirror, oval, box, arc, strip, curve, starry, cut, star, eye, cheek, mouth, face, bow, hold, shows, bubbles,
};
