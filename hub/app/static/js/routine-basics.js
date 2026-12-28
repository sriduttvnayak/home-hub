/* What every routine picture needs, whatever its style: three.js, the palette, timing helpers and grouping. */
import * as THREE from "../vendor/three-0.184.0/three.module.min.js";

const { PI, sin, max, min } = Math;
const TAU = PI * 2;
const C = {
  white: "#fffdfa", cream: "#fff0d2", pink: "#ff5fa2", blush: "#ffb3d1", red: "#ff4d5e", orange: "#ff9a3d", yellow: "#ffd640",
  green: "#5ccf7f", sky: "#4fbdf7", blue: "#5b7cfa", purple: "#8b6cf6", ink: "#2f2140", water: "#7edcff",
};

const swell = (p) => sin(PI * p); // 0 at rest, 1 mid-show
const part = (p, from, to) => min(1, max(0, (p - from) / (to - from))); // progress through one stretch of the show
const ease = (x) => x * x * (3 - 2 * x);

function group(children, { pos = [0, 0, 0], rot = [0, 0, 0], scale = 1 } = {}) {
  const g = new THREE.Group();
  g.add(...children);
  g.position.set(...pos);
  g.rotation.set(...rot);
  g.scale.setScalar(scale);
  return g;
}

export { THREE, TAU, C, swell, part, ease, group };
