import { TAU, C, swell, part, ease, group, smooth, mirror, oval, box, strip, curve, cut, star, eye, cheek, mouth, bubbles, hold, shows } from "../routine-paper.js";

const { PI, sin, cos, abs, min, max } = Math;

export default function teeth() {
  const outline = smooth(mirror([[0, 0.74], [0.4, 0.88], [0.76, 0.7], [0.84, 0.24], [0.7, -0.22], [0.64, -0.74], [0.44, -0.94], [0.27, -0.72], [0.15, -0.36], [0, -0.28]]));
  const dull = cut(outline, "#e3d9ba", 0), shiny = group([cut(outline, "#ffffff", 0), cut(strip(curve([[-0.66, 0.3], [-0.62, 0.55], [-0.42, 0.7]]), 0.07), "#cfeaff", 0.045)]);
  const smudge = (x, y, size, color, turn = 0) => cut(smooth([[-0.17, 0.02], [-0.05, 0.12], [0.08, 0.06], [0.18, 0.03], [0.12, -0.09], [-0.02, -0.06], [-0.12, -0.1]]), color, 0.05, { x, y, turn, scale: size });
  const cavity = group([cut(smooth([[-0.16, 0], [-0.05, 0.14], [0.14, 0.09], [0.17, -0.06], [0, -0.14]]), "#8a5f38", 0), cut(oval(0.09, 0.075), "#3a2118", 0.045)], { pos: [-0.36, 0.62, 0.05] });
  const dirt = [smudge(0.14, 0.62, 1.1, "#a5854f"), cavity, smudge(-0.62, 0.02, 0.8, "#8f7040", 1.2), smudge(0.46, -0.5, 0.95, "#a5854f", 0.5), smudge(-0.44, -0.55, 1.05, "#8f7040", -0.4)];
  const glints = [[-0.86, 0.78, 0.2], [0.6, -0.36, 0.14], [-0.8, -0.5, 0.13]].map(([x, y, r]) => star(r, "#ffe680", 0.1, { x, y }));
  const brow = (s) => cut(strip([[s * -0.1, 0.05], [s * 0.1, -0.05]], 0.05), C.ink, 0.1, { x: s * 0.33, y: 0.38 });
  const happy = mouth(0, 0.02, 0.1, 1.25), sad = group([mouth(0, -0.06, 0.1, 1.15, false), brow(-1), brow(1)]);
  const tooth = group([dull, shiny, ...[-1, 1].flatMap((s) => [eye(s * 0.31, 0.17, 0.1, 1.15), cheek(s * 0.53, -0.04, 0.1, 1.15)]), happy, sad, ...dirt, ...glints], { pos: [-0.36, 0, 0] });
  const bristles = [[-0.4, -0.06], [0.4, -0.06], ...[...Array(5)].flatMap((_, i) => [[0.4 - i * 0.16, -0.34], [0.32 - i * 0.16, -0.27], [0.24 - i * 0.16, -0.34]])];
  const brush = group([
    cut(bristles, C.sky, 0), cut(box(0.8, 0.12, 0.02), C.white, 0.045, { y: -0.13 }),
    cut(smooth([[-0.4, -0.34], [-0.24, -0.27], [0, -0.3], [0.24, -0.27], [0.4, -0.34], [0.26, -0.5], [0.08, -0.44], [-0.08, -0.52], [-0.28, -0.45]]), "#9beccb", 0.05),
    cut(strip([[-0.38, 0], [0.3, 0], [0.55, 0], [1.28, 0]], 0.24, 0.24), C.pink, 0.09), cut(strip([[0.62, 0], [1.2, 0]], 0.08), "#ff9cc6", 0.135),
  ]);
  const foam = bubbles([[-0.7, 0.4, 0.6, 0.14], [-0.2, 0.5, 0.65, 0.17], [0.15, 0.3, 0.65, 0.12], [-0.45, 0.6, 0.6, 0.11], [0, 0.6, 0.65, 0.13]], 0.75);
  brush.position.set(0.7, 0.62, 0.17);
  brush.rotation.z = -0.95;
  const whole = group([tooth, brush, foam.group], { pos: [-0.05, 0, 0] });
  /** Bring the brush to the top of the tooth; returns how close it is. */
  const reach = (p, near = ease(min(1, swell(p) * 1.8))) => {
    brush.position.x -= 0.78 * near;
    brush.position.y += 0.26 * near;
    brush.rotation.z += 0.85 * near;
    return near;
  };
  return shows(whole, [
    (p) => { // scrubbing from side to side
      const scrub = sin(p * TAU * 6) * reach(p);
      brush.position.x += scrub * 0.26;
      tooth.rotation.z = scrub * 0.07;
      foam.tick(p);
    },
    (p) => { // little circles
      const near = reach(p), a = p * TAU * 5;
      brush.position.x += 0.24 * sin(a) * near;
      brush.position.y += (0.16 * cos(a) - 0.12) * near;
      tooth.rotation.z = 0.05 * sin(a) * near;
      foam.tick(p);
    },
    (p) => { // long strokes up and down
      const near = reach(p), down = (0.5 - 0.5 * cos(p * TAU * 5)) * near;
      brush.position.y -= 0.62 * down;
      tooth.position.y = -0.05 * down;
      tooth.scale.y = 1 - 0.04 * down;
      foam.tick(p);
    },
    (p) => { // all the way around the edge and back
      const near = hold(p, 0.02, 0.16, 0.78, 0.98), a = 0.73 + 1.25 * sin(part(p, 0.08, 0.86) * TAU * 1.5) * swell(part(p, 0.08, 0.86));
      brush.position.x += (-0.36 + cos(a) * 0.95 - 0.7) * near;
      brush.position.y += (sin(a) * 0.9 - 0.62) * near;
      brush.rotation.z += (a - PI / 2 + 0.95) * near;
      tooth.rotation.z = 0.08 * sin(p * TAU * 6) * near;
      foam.tick(p);
    },
    (p) => { // the brush tickles, and the tooth hops and giggles
      const near = reach(p), hop = abs(sin(p * TAU * 2)) * swell(p);
      brush.position.x += 0.1 * sin(p * TAU * 9) * near;
      brush.position.y += 0.3 * hop;
      tooth.position.y = 0.3 * hop;
      tooth.rotation.z = 0.14 * sin(p * TAU * 4) * swell(p);
      foam.tick(p);
    },
    (p) => { // a quick scrub, then the tooth twirls and the brush flips
      const near = reach(p, hold(p, 0.03, 0.18, 0.5, 0.64)), q = part(p, 0.56, 0.95);
      brush.position.x += 0.24 * sin(p * TAU * 7) * near;
      brush.position.x -= 0.1 * swell(q);
      brush.position.y -= 0.2 * swell(q);
      brush.scale.setScalar(1 - 0.3 * swell(q)); // the handle stays on the card
      brush.rotation.z -= TAU * ease(q);
      tooth.rotation.y = TAU * ease(q);
      tooth.position.y = 0.2 * swell(q);
      foam.tick(p);
    },
  ], (p, done, justDone) => { // finishing the step scrubs the dirt off spot by spot; after that the tooth stays clean
    const q = !done ? 0 : justDone && p > 0 ? p : 1;
    shiny.visible = happy.visible = q > 0.5;
    dull.visible = sad.visible = !shiny.visible;
    dirt.forEach((d, i) => {
      const left = 1 - part(q, 0.2 + i * 0.09, 0.32 + i * 0.09);
      d.visible = left > 0;
      d.scale.multiplyScalar(max(0.001, left));
    });
    glints.forEach((s, i) => {
      const shine = part(q, 0.72 + i * 0.06, 0.84 + i * 0.06);
      s.visible = shine > 0;
      s.scale.setScalar(max(0.001, shine * (1 + 0.5 * sin(shine * PI))));
    });
  });
}
