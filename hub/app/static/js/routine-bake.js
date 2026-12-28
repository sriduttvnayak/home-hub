/* Fuses the parts of a model that never move, so it takes a few draw calls instead of dozens. */
import * as THREE from "../vendor/three-0.184.0/three.module.min.js";

const SAMPLES = 60;

/** Every node whose own position, turn, size or visibility changes at some point in any of its shows, or once the step is done. */
function movingNodes(model) {
  const nodes = [];
  model.group.traverse((n) => nodes.push(n));
  const pose = (n) => { n.updateMatrix(); return [n.visible, ...n.matrix.elements]; };
  model.tick(0);
  const rest = nodes.map(pose), moving = new Set([model.group]);
  const compare = () => nodes.forEach((n, j) => { if (!moving.has(n) && pose(n).some((v, k) => v !== rest[j][k])) moving.add(n); });
  model.tick(0, true);
  compare();
  for (let show = 0; show < (model.shows || 1); show++) {
    for (let i = 1; i < SAMPLES; i++) { model.tick(i / SAMPLES, false, false, show); compare(); }
  }
  model.tick(0);
  return moving;
}

/** Meshes that can share one material once their colors are stored per point. */
function finish(m) {
  const { type, roughness, metalness, side, transparent, opacity, emissive, emissiveIntensity } = m.material;
  return [type, roughness, metalness, side, transparent, opacity, emissive.getHex(), emissive.getHex() && emissiveIntensity].join();
}

function fuse(parts) {
  const pos = [], nor = [], col = [], index = [], v = new THREE.Vector3(), turn = new THREE.Matrix3();
  parts.forEach(({ mesh, matrix }) => {
    const { position, normal } = mesh.geometry.attributes, order = mesh.geometry.index, { r, g, b } = mesh.material.color;
    const start = pos.length / 3, count = order ? order.count : position.count, mirrored = matrix.determinant() < 0;
    turn.getNormalMatrix(matrix);
    for (let i = 0; i < position.count; i++) {
      pos.push(...v.fromBufferAttribute(position, i).applyMatrix4(matrix));
      nor.push(...v.fromBufferAttribute(normal, i).applyMatrix3(turn).normalize());
      col.push(r, g, b);
    }
    for (let i = 0; i < count; i += 3) {
      const [a, c, d] = [i, i + (mirrored ? 2 : 1), i + (mirrored ? 1 : 2)].map((k) => start + (order ? order.getX(k) : k));
      index.push(a, c, d);
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  geometry.setIndex(index);
  const first = parts[0].mesh, material = first.material.clone();
  material.color.set("#ffffff");
  material.vertexColors = true;
  const whole = new THREE.Mesh(geometry, material);
  whole.castShadow = first.castShadow;
  whole.receiveShadow = first.receiveShadow;
  return whole;
}

function bake(model) {
  const moving = movingNodes(model);
  model.group.updateMatrixWorld(true);
  moving.forEach((owner) => {
    const kinds = new Map(), inverse = owner.matrixWorld.clone().invert(), step = new THREE.Matrix4();
    const collect = (node) => {
      if (node !== owner && moving.has(node)) return;
      if (node.isMesh) {
        const key = finish(node), place = inverse.clone().multiply(node.matrixWorld);
        if (!kinds.has(key)) kinds.set(key, []);
        if (node.isInstancedMesh) {
          for (let i = 0; i < node.count; i++) {
            node.getMatrixAt(i, step);
            kinds.get(key).push({ mesh: node, matrix: place.clone().multiply(step) });
          }
        } else kinds.get(key).push({ mesh: node, matrix: place });
      }
      node.children.forEach(collect);
    };
    if (owner.isMesh) return; // a single moving part has nothing to join
    collect(owner);
    owner.userData.fused = [...kinds.values()].map(fuse);
  });
  // Keep moving parts attached to their nearest moving ancestor, then drop everything that was fused
  moving.forEach((node) => {
    if (node === model.group) return;
    let up = node.parent;
    while (!moving.has(up)) up = up.parent;
    if (up !== node.parent) node.userData.still = up.matrixWorld.clone().invert().multiply(node.parent.matrixWorld);
    node.userData.up = up;
  });
  const parts = [...moving];
  parts.forEach((n) => { if (!n.isMesh) n.clear(); });
  parts.forEach((n) => {
    if (n.userData.fused && n.userData.fused.length) n.add(...n.userData.fused);
    if (!n.userData.up) return;
    if (n.userData.still) { // the unmoving groups between them become one fixed offset
      const offset = new THREE.Group();
      n.userData.still.decompose(offset.position, offset.quaternion, offset.scale);
      n.userData.up.add(offset.add(n));
    } else n.userData.up.add(n);
  });
  return model;
}

export { bake };
