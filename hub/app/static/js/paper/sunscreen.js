import { TAU, C, swell, part, ease, group, smooth, mirror, oval, box, strip, starry, cut, eye, cheek, mouth, hold, shows } from "../routine-paper.js";

const { PI, sin, cos, abs, max, min } = Math;

export default function sunscreen() {
  // A squeezy tube standing on its cap, pressed flat at the top
  const tube = group([
    cut(smooth(mirror([[0, 0.72], [0.5, 0.72], [0.47, 0.2], [0.4, -0.3], [0.27, -0.64], [0, -0.66]])), C.sky, 0), cut(box(1.08, 0.17, 0.04), C.white, 0.05, { y: 0.72 }),
    cut(box(0.62, 0.34, 0.07), C.white, 0.05, { y: -0.78 }), ...[-0.15, 0, 0.15].map((x) => cut(strip([[x, -0.7], [x, -0.86]], 0.035), "#cfd6ea", 0.095)),
    cut(starry(0.29, 9, 0.68), C.white, 0.05, { y: 0.02 }), cut(oval(0.15), C.yellow, 0.1, { y: 0.02 }), cut(strip([[-0.34, 0.5], [-0.3, 0.1]], 0.06), "#a5e0ff", 0.05),
  ]);
  const brow = (s) => cut(strip([[s * -0.1, -0.05], [s * 0.1, 0.05]], 0.055), C.ink, 0.14, { x: s * 0.18, y: 0.22 });
  const cheeks = (color) => [-1, 1].map((s) => cheek(s * 0.32, -0.08, 0.14, 0.85, color));
  const grumpy = group([brow(-1), brow(1), ...cheeks(C.red), mouth(0, -0.2, 0.14, 1, false)]);
  const happy = group([...cheeks("#ff8f6b"), mouth(0, -0.13, 0.14, 1.25)]);
  const sun = group([
    cut(starry(0.76, 11, 0.7), C.orange, 0), cut(starry(0.64, 11, 0.76, PI / 2 + PI / 11), "#ffb84d", 0.045), cut(oval(0.48), C.yellow, 0.09), eye(-0.17, 0.05, 0.14, 0.95), eye(0.17, 0.05, 0.14, 0.95), grumpy, happy,
  ]);
  const beams = [...Array(10)].map((_, i) => cut(strip([[0, 0], [0.13, 0]], 0.09, 0.06), i % 2 ? C.red : C.yellow, 0, { turn: (i / 10) * TAU + TAU / 20 }));
  const blobs = [0.12, 0.09, 0.11].map((r) => cut(oval(r, r * 0.9, 20), C.white));
  sun.position.set(0.66, 0.3, 0);
  tube.position.set(-0.74, -0.05, 0.1);
  blobs.forEach((b) => { b.visible = false; });
  /** Rays shoot out of the sun, wherever it is; `calm` 1 pulls them in. */
  const rays = (p, calm = 0) => {
    const grow = sun.scale.x;
    beams.forEach((b, i) => {
      const a = (i / 10) * TAU + TAU / 20, q = (p * 5) % 1, out = min(1, q / 0.65), again = part(q, 0.65, 1);
      const size = (again ? again : 1 - out * out) * (1 - 0.95 * calm), r = (again ? 0.7 + 0.1 * again : 0.8 + 0.36 * out) * grow;
      b.scale.setScalar(max(0.001, size * min(1, grow)));
      b.position.set(sun.position.x + cos(a) * r, sun.position.y + sin(a) * r, sun.position.z);
    });
  };
  rays(0);
  const fuming = (p) => { sun.rotation.z = 0.07 * sin(p * TAU * 8) * swell(part(p, 0, 0.5)); };
  /** Tip over and squirt cream until the sun backs off. `high` is how far the cream flies up. */
  const squirt = (p, lean = 1.95, high = 0.12) => {
    const fume = swell(part(p, 0, 0.5)), aim = hold(p, 0.32, 0.46, 0.8, 0.95), back = hold(p, 0.58, 0.68, 0.82, 0.97);
    fuming(p);
    sun.scale.setScalar(1 + 0.1 * fume - 0.2 * back);
    sun.position.x += 0.1 * back;
    sun.position.y += 0.05 * back;
    sun.rotation.z -= 0.15 * back;
    rays(p, back);
    tube.position.x += 0.04 * aim;
    tube.position.y += 0.02 * aim;
    tube.position.z += 0.15 * aim;
    tube.rotation.z = lean * aim;
    tube.scale.x = 1 - 0.12 * abs(sin(part(p, 0.46, 0.78) * PI * 3));
    // The cream leaves from the cap, which is 0.95 from the middle of the tube
    const x = tube.position.x + 0.95 * sin(lean), y = tube.position.y - 0.95 * cos(lean);
    blobs.forEach((b, i) => {
      const q = part(p, 0.48 + i * 0.09, 0.6 + i * 0.09);
      b.visible = q > 0 && q < 1;
      b.position.set(x + (0.5 - x) * q, y + (0.28 - y) * q + high * swell(q), 0.3);
      b.scale.setScalar(1 + 0.5 * part(q, 0.75, 1));
    });
  };
  return shows(group([tube, sun, ...beams, ...blobs]), [
    (p) => squirt(p), // the sun fumes and shoots rays; the tube tips over and squirts cream until it backs off
    (p) => { // the tube turns a cartwheel before it squirts
      const q = part(p, 0.04, 0.44);
      squirt(p);
      tube.rotation.z -= TAU * ease(q);
      tube.position.y += 0.45 * swell(q);
    },
    (p) => { // it lobs the cream in high arcs
      squirt(p, 2.5, 0.5);
      tube.position.y += 0.12 * swell(part(p, 0.05, 0.35));
    },
    (p) => { // a hug
      const hug = hold(p, 0.2, 0.42, 0.72, 0.94), squeeze = abs(sin(part(p, 0.4, 0.76) * PI * 3));
      fuming(p);
      tube.position.x += 0.3 * hug;
      tube.position.z += 0.1 * hug;
      tube.rotation.z = -0.2 * hug - 0.06 * sin(p * TAU * 4) * hug;
      sun.position.x -= 0.12 * hug;
      sun.rotation.z += 0.16 * hug;
      sun.scale.setScalar(1 + 0.07 * squeeze);
      rays(p, hug);
    },
    (p) => { // peekaboo: the sun hides behind the tube and pops out again
      const hide = hold(p, 0.08, 0.34, 0.52, 0.68), pop = swell(part(p, 0.6, 0.9));
      sun.position.x -= 1.4 * hide;
      sun.position.y += 0.12 * pop - 0.25 * hide;
      sun.position.z = -0.2 * hide;
      sun.scale.setScalar(1 - 0.5 * hide + 0.18 * pop);
      rays(p, hide);
      tube.rotation.z = 0.08 * sin(p * TAU * 4) * swell(p);
      tube.position.y += 0.1 * pop;
    },
    (p) => { // the sun sets and rises, and the tube jumps for joy
      const low = hold(p, 0.05, 0.32, 0.4, 0.62), hop = abs(sin(part(p, 0.6, 0.96) * PI * 2));
      sun.position.y += 0.2 * swell(part(p, 0.55, 0.9)) - 0.75 * low;
      sun.scale.setScalar(1 - 0.45 * low + 0.12 * swell(part(p, 0.55, 0.9)));
      sun.rotation.z = TAU * ease(part(p, 0.32, 0.9));
      rays(p, low);
      tube.position.y += 0.35 * hop;
      tube.rotation.z = 0.12 * sin(part(p, 0.6, 0.96) * TAU) - 0.1 * low;
    },
  ], (p, done, justDone) => {
    happy.visible = done && !(justDone && p > 0 && p < 0.66); // finishing the step wins it over, and it smiles for the rest of the day
    grumpy.visible = !happy.visible;
  });
}
