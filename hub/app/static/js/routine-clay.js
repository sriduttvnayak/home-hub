/* Sculpts smooth toy shapes: simple forms are melted into each other like clay, then wrapped in one seamless skin. */
import * as THREE from "../vendor/three-0.184.0/three.module.min.js";

const { abs, hypot, max, min } = Math;

/* Each form is { d(x, y, z) -> distance to its surface, box: [min x, y, z, max x, y, z] }. */
function posed(d, reach, [x, y, z], rot) {
  const box = [x - reach, y - reach, z - reach, x + reach, y + reach, z + reach];
  if (!rot) return { d: (a, b, c) => d(a - x, b - y, c - z), box };
  const e = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rot)).elements; // applied in reverse, by its transpose
  return {
    d(a, b, c) {
      a -= x; b -= y; c -= z;
      return d(e[0] * a + e[1] * b + e[2] * c, e[4] * a + e[5] * b + e[6] * c, e[8] * a + e[9] * b + e[10] * c);
    },
    box,
  };
}

const egg = (pos, [rx, ry, rz], rot) => posed((x, y, z) => {
  const k = hypot(x / rx, y / ry, z / rz), g = hypot(x / (rx * rx), y / (ry * ry), z / (rz * rz));
  return g < 1e-6 ? -min(rx, ry, rz) : (k * (k - 1)) / g;
}, max(rx, ry, rz), pos, rot);

/** A sausage from a to b whose thickness runs from ra to rb. */
function limb(a, b, ra, rb = ra) {
  const v = b.map((q, i) => q - a[i]), len = v.reduce((s, q) => s + q * q, 0), r = max(ra, rb);
  return {
    d(x, y, z) {
      const px = x - a[0], py = y - a[1], pz = z - a[2];
      const t = min(1, max(0, (px * v[0] + py * v[1] + pz * v[2]) / len));
      return hypot(px - v[0] * t, py - v[1] * t, pz - v[2] * t) - (ra + (rb - ra) * t);
    },
    box: [0, 1, 2].map((i) => min(a[i], b[i]) - r).concat([0, 1, 2].map((i) => max(a[i], b[i]) + r)),
  };
}

/** An even tube through a list of points, with no bulges at the bends. */
function rope(points, r) {
  const parts = points.slice(1).map((q, i) => limb(points[i], q, r));
  return {
    d: (x, y, z) => parts.reduce((near, s) => min(near, s.d(x, y, z)), Infinity),
    box: [0, 1, 2].map((i) => min(...parts.map((s) => s.box[i]))).concat([3, 4, 5].map((i) => max(...parts.map((s) => s.box[i])))),
  };
}

const brick = (pos, [w, h, l], r, rot) => posed((x, y, z) => {
  const a = abs(x) - w + r, b = abs(y) - h + r, c = abs(z) - l + r;
  return hypot(max(a, 0), max(b, 0), max(c, 0)) + min(max(a, b, c), 0) - r;
}, hypot(w, h, l), pos, rot);

/** A disc lying flat, `r` across and `h` half-thick, with edges rounded by `e`; `long` stretches it front to back. */
const puck = (pos, r, h, e, rot, long = 1) => posed((x, y, z) => {
  const a = hypot(x, z / long) - r + e, b = abs(y) - h + e;
  return hypot(max(a, 0), max(b, 0)) + min(max(a, b), 0) - e;
}, hypot(r * long, h), pos, rot);

const loop = (pos, r, thick, rot, long = 1) => posed(
  (x, y, z) => hypot(hypot(x, z / long) - r, y) - thick, (r + thick) * long, pos, rot);

const custom = (d, box) => ({ d, box });

function blend(a, b, k) {
  const h = max(k - abs(a - b), 0) / k;
  return min(a, b) - h * h * k * 0.25;
}

function melted(forms, k, x, y, z) {
  let d = forms[0].d(x, y, z);
  for (let i = 1; i < forms.length; i++) d = blend(d, forms[i].d(x, y, z), k);
  return d;
}

/** Travel from `from` along `way` until the melted forms are touched, so details can sit exactly on the skin. */
function touch(forms, k, from, way) {
  const p = [...from];
  for (let i = 0; i < 60; i++) {
    const d = melted(forms, k, ...p);
    if (d < 0.0005) break;
    p.forEach((q, a) => { p[a] = q + way[a] * d * 0.9; });
  }
  const e = 0.01, slope = [0, 1, 2].map((a) => {
    const near = [...p], far = [...p];
    near[a] -= e; far[a] += e;
    return melted(forms, k, ...far) - melted(forms, k, ...near);
  });
  const len = hypot(...slope) || 1;
  return { point: p, out: slope.map((q) => q / len) };
}

/** Shallow dents and swells, as if pressed by hand. The skin moves by at most DENT, too little to bury a face or a stripe;
    the light is bent further than that, so the dents show softly inside while outlines stay clean. */
const DENT = 0.007, BEND = 7;
const WAVES = [[5.1, 3.7, 2.9, 0.4], [-3.3, 6.2, 4.1, 1.9], [7.4, -2.6, 5.3, 4.2], [2.2, 8.3, -6.1, 2.7]];
function handmade(pos, nor) {
  for (let i = 0; i < pos.length; i += 3) {
    let h = 0, gx = 0, gy = 0, gz = 0;
    for (const [a, b, c, shift] of WAVES) {
      const t = a * pos[i] + b * pos[i + 1] + c * pos[i + 2] + shift, s = Math.cos(t);
      h += Math.sin(t); gx += a * s; gy += b * s; gz += c * s;
    }
    const size = DENT / WAVES.length, nx = nor[i], ny = nor[i + 1], nz = nor[i + 2];
    const up = gx * nx + gy * ny + gz * nz, bend = size * BEND;
    const x = nx - bend * (gx - up * nx), y = ny - bend * (gy - up * ny), z = nz - bend * (gz - up * nz), len = hypot(x, y, z);
    pos[i] += nx * h * size; pos[i + 1] += ny * h * size; pos[i + 2] += nz * h * size;
    nor[i] = x / len; nor[i + 1] = y / len; nor[i + 2] = z / len;
  }
}

/** Melt `forms` together over distance `k`, carve out `cut` with an edge softened by `soft`, then keep what is inside `keep`. */
function sculpt(forms, { k = 0.15, cut = [], soft = 0.06, keep = null, detail = 42 } = {}) {
  const field = (adds, cuts, x, y, z) => {
    let d = melted(adds, k, x, y, z);
    for (let i = 0; i < cuts.length; i++) d = -blend(-d, cuts[i].d(x, y, z), soft);
    return keep ? -blend(-d, -keep(x, y, z), soft) : d;
  };
  /** The forms and cuts that can matter within `r` of a point; measuring only those is what keeps building fast. */
  const nearby = ([adds, cuts], x, y, z, r) => {
    if (adds.length + cuts.length < 3) return [adds, cuts];
    const slack = 2.8 * r, far = adds.map((f) => f.d(x, y, z)), least = min(...far);
    return [adds.filter((_, i) => far[i] <= least + 2.5 * k + slack), cuts.filter((c) => c.d(x, y, z) <= soft + k - least + slack)];
  };
  const lo = [0, 1, 2].map((i) => min(...forms.map((f) => f.box[i])) - k * 0.3);
  const hi = [3, 4, 5].map((i) => max(...forms.map((f) => f.box[i])) + k * 0.3);
  const cell = max(...hi.map((q, i) => q - lo[i])) / (detail * 0.85); // the normals are exact, so a coarse skin still looks smooth
  const origin = lo.map((q) => q - cell * 1.5), [nx, ny, nz] = hi.map((q, i) => Math.ceil((q - lo[i]) / cell) + 4);
  const at = (i, j, l) => i + nx * (j + ny * l);
  const values = new Float32Array(nx * ny * nz);
  // Measure block by block, skipping blocks that are clearly far from the surface
  const B = 4, half = cell * (B - 1) * 0.87, reach = half * 1.4, all = [forms, cut];
  for (let l = 0; l < nz; l += B) for (let j = 0; j < ny; j += B) for (let i = 0; i < nx; i += B) {
    const mid = (B - 1) / 2, x = origin[0] + (i + mid) * cell, y = origin[1] + (j + mid) * cell, z = origin[2] + (l + mid) * cell;
    const d = field(forms, cut, x, y, z), far = abs(d) > reach, [adds, cuts] = far ? all : nearby(all, x, y, z, half);
    for (let n = l; n < min(nz, l + B); n++) for (let m = j; m < min(ny, j + B); m++) for (let h = i; h < min(nx, i + B); h++) {
      values[at(h, m, n)] = far ? d : field(adds, cuts, origin[0] + h * cell, origin[1] + m * cell, origin[2] + n * cell);
    }
  }
  const ids = new Int32Array(values.length).fill(-1), pos = [], nor = [], index = [], eps = cell * 0.2;
  /** Which way the surface faces, from four samples around the point. */
  const facing = (adds, cuts, x, y, z) => {
    const a = field(adds, cuts, x + eps, y - eps, z - eps), b = field(adds, cuts, x - eps, y - eps, z + eps);
    const c = field(adds, cuts, x - eps, y + eps, z - eps), d = field(adds, cuts, x + eps, y + eps, z + eps);
    const gx = a - b - c + d, gy = c - a - b + d, gz = b - a - c + d, len = hypot(gx, gy, gz) || 1;
    nor.push(gx / len, gy / len, gz / len);
  };
  // One point per grid cell the surface passes through, pulled onto the true surface
  for (let l = 0; l < nz - 1; l++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const o = at(i, j, l), up = nx * ny, inside = values[o] < 0;
    if (inside === values[o + 1] < 0 && inside === values[o + nx] < 0 && inside === values[o + nx + 1] < 0 && inside === values[o + up] < 0
      && inside === values[o + up + 1] < 0 && inside === values[o + up + nx] < 0 && inside === values[o + up + nx + 1] < 0) continue;
    let n = 0, x = 0, y = 0, z = 0;
    for (let e = 0; e < 12; e++) {
      const axis = e >> 2, u = e & 1, v = (e >> 1) & 1;
      const c = axis === 0 ? [0, u, v] : axis === 1 ? [u, 0, v] : [u, v, 0];
      const a = values[at(i + c[0], j + c[1], l + c[2])];
      const b = values[at(i + c[0] + (axis === 0), j + c[1] + (axis === 1), l + c[2] + (axis === 2))];
      if (a < 0 === b < 0) continue;
      const t = a / (a - b);
      x += c[0] + (axis === 0) * t; y += c[1] + (axis === 1) * t; z += c[2] + (axis === 2) * t; n++;
    }
    x = origin[0] + (i + x / n) * cell; y = origin[1] + (j + y / n) * cell; z = origin[2] + (l + z / n) * cell;
    // Pull it onto the surface along the slope between the cell's corners, which are already measured
    const [adds, cuts] = nearby(all, x, y, z, cell + eps);
    const v0 = values[o], v1 = values[o + 1], v2 = values[o + nx], v3 = values[o + nx + 1], v4 = values[o + up], v5 = values[o + up + 1], v6 = values[o + up + nx], v7 = values[o + up + nx + 1];
    const gx = v1 + v3 + v5 + v7 - v0 - v2 - v4 - v6, gy = v2 + v3 + v6 + v7 - v0 - v1 - v4 - v5, gz = v4 + v5 + v6 + v7 - v0 - v1 - v2 - v3;
    const len = hypot(gx, gy, gz) || 1, d = max(-cell, min(cell, field(adds, cuts, x, y, z) / max(len / (4 * cell), 0.3))) / len;
    x -= gx * d; y -= gy * d; z -= gz * d;
    ids[o] = pos.length / 3;
    pos.push(x, y, z);
    facing(adds, cuts, x, y, z);
  }
  const quad = (inside, a, b, c, d) => (inside ? index.push(a, b, c, a, c, d) : index.push(a, c, b, a, d, c));
  for (let l = 1; l < nz - 1; l++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const here = values[at(i, j, l)] < 0;
    if (here !== values[at(i + 1, j, l)] < 0) quad(here, ids[at(i, j - 1, l - 1)], ids[at(i, j, l - 1)], ids[at(i, j, l)], ids[at(i, j - 1, l)]);
    if (here !== values[at(i, j + 1, l)] < 0) quad(here, ids[at(i - 1, j, l - 1)], ids[at(i - 1, j, l)], ids[at(i, j, l)], ids[at(i, j, l - 1)]);
    if (here !== values[at(i, j, l + 1)] < 0) quad(here, ids[at(i - 1, j - 1, l)], ids[at(i, j - 1, l)], ids[at(i, j, l)], ids[at(i - 1, j, l)]);
  }
  handmade(pos, nor);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(index);
  return g;
}

export { sculpt, touch, egg, limb, rope, brick, puck, loop, custom };
