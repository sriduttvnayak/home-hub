/* The backup style: the clay models in pictures/ with their skin gathered into big flat facets, like folded card.
   Nothing here is downloaded unless a paper picture fails, or STYLE in routine-models.js says "lowpoly". */
import { THREE } from "./routine-basics.js";
import potty from "./pictures/potty.js";
import teeth from "./pictures/teeth.js";
import combHair from "./pictures/hair.js";
import dress from "./pictures/dressed.js";
import breakfast from "./pictures/breakfast.js";
import dinner from "./pictures/dinner.js";
import milk from "./pictures/milk.js";
import sunscreen from "./pictures/sunscreen.js";
import shoes from "./pictures/shoes.js";
import toys from "./pictures/toys.js";
import bath from "./pictures/bath.js";
import pajamas from "./pictures/pajamas.js";
import story from "./pictures/story.js";

/** By step id without its routine prefix, so "m-teeth" and "b-teeth" share one model; a full id gives one step its own. */
const CLAY = { potty, teeth, hair: combHair, dressed: dress, breakfast, dinner, milk, sunscreen, shoes, toys, bath, pajamas, story,
  "b-milk": () => milk("#26262e", [-0.2]), // a black and white cow; the white rim keeps the eye visible on its patch
};


const { min, max, abs, floor } = Math;

/** How thick a closed shape is on average: a third of a ball's radius, half of a rope's. */
function thickness(geometry) {
  const { position } = geometry.attributes, order = geometry.index, v = [0, 1, 2].map(() => new THREE.Vector3()), t = new THREE.Triangle();
  let area = 0, volume = 0;
  for (let i = 0; i < (order ? order.count : position.count); i += 3) {
    v.forEach((q, k) => q.fromBufferAttribute(position, order ? order.getX(i + k) : i + k));
    area += t.set(...v).getArea();
    volume += v[0].dot(v[1].clone().cross(v[2])) / 6;
  }
  return abs(volume) / area;
}

/** Pull the points in each `cell`-sized box together; the few triangles left are flat. */
function facets(geometry, cell) {
  const { position } = geometry.attributes, order = geometry.index, boxes = new Map(), of = [], pos = [];
  for (let i = 0; i < position.count; i++) {
    const p = [position.getX(i), position.getY(i), position.getZ(i)], key = p.map((v) => floor(v / cell + 0.5)).join();
    if (!boxes.has(key)) boxes.set(key, [0, 0, 0, 0]);
    const b = boxes.get(key);
    p.forEach((v, a) => { b[a] += v; });
    b[3]++;
    of.push(b);
  }
  for (let i = 0; i < (order ? order.count : position.count); i += 3) {
    const t = [0, 1, 2].map((k) => of[order ? order.getX(i + k) : i + k]);
    if (t[0] !== t[1] && t[1] !== t[2] && t[0] !== t[2]) t.forEach((b) => pos.push(b[0] / b[3], b[1] / b[3], b[2] / b[3]));
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  out.computeVertexNormals(); // no shared points, so every facet is flat
  return out;
}

function lowPoly(make) {
  const model = make(), done = new Map(); // some parts share one shape
  model.group.traverse((m) => {
    if (!m.isMesh || m.material.transparent || m.material.side === THREE.DoubleSide) return; // glass and thin sheets stay as they are
    const size = max(...m.scale.toArray().map(abs));
    m.geometry.computeBoundingSphere();
    if (m.geometry.boundingSphere.radius * size < 0.17) return; // eyes, cheeks, smiles and buttons stay readable
    if (!done.has(m.geometry)) done.set(m.geometry, facets(m.geometry, min(0.22, max(0.05, thickness(m.geometry) * size)) / size));
    m.geometry = done.get(m.geometry);
    m.material.setValues({ roughness: 0.75, clearcoat: 0 });
  });
  return model;
}

const MODELS = Object.fromEntries(Object.entries(CLAY).map(([kind, make]) => [kind, () => lowPoly(make)]));

export { MODELS };
