/* What the 3D house is made of: surfaces (wood, tile, cloth, drawn here instead of downloaded) and soft-edged shapes. Sizes are in feet. */
import { THREE, group } from "./routine-basics.js";

const { PI, sin, cos, min, max, abs, sign, floor, round } = Math;

/** Always the same "random" numbers, so the house looks the same on every visit. */
function dice(seed) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

/* ---------- Surfaces ---------- */
function picture(feet, size, paintIt) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  paintIt(canvas.getContext("2d"), size, dice(size + round(feet * 97)));
  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.setScalar(1 / feet); // shapes measure their surface in feet
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}
const shade = (light, alpha) => (light ? `rgba(255,255,255,${alpha})` : `rgba(40,20,5,${alpha})`);

function grain(c, x, y, w, h, rand, strength) {
  c.save();
  c.beginPath();
  c.rect(x, y, w, h);
  c.clip();
  for (let i = 0; i < h / 2.2; i++) {
    const at = y + rand() * h, wave = rand() * 6, phase = rand() * 6;
    c.strokeStyle = shade(rand() < 0.35, strength * (0.3 + rand()));
    c.lineWidth = 0.6 + rand() * 1.8;
    c.beginPath();
    for (let k = 0; k <= 12; k++) c.lineTo(x + (w * k) / 12, at + sin(phase + k * 0.6) * wave);
    c.stroke();
  }
  c.restore();
}
const wood = (color, strength = 0.12) => () => picture(4, 512, (c, s, rand) => {
  c.fillStyle = color;
  c.fillRect(0, 0, s, s);
  grain(c, 0, 0, s, s, rand, strength);
});
const planks = (colors) => () => picture(8, 1024, (c, s, rand) => {
  const rows = 16, h = s / rows;
  for (let r = 0; r < rows; r++) {
    const shift = rand() * s, length = s / 2;
    for (let k = -1; k < 3; k++) {
      const x = floor(shift + k * length - length), color = colors[floor(rand() * colors.length)];
      for (const wrap of [x, x + s]) {
        c.fillStyle = color;
        c.fillRect(wrap, r * h, length, h);
      }
      grain(c, x, r * h, length, h, rand, 0.085);
      c.fillStyle = "rgba(255,245,230,.12)";
      for (const wrap of [x, x + s]) c.fillRect(wrap + 1.8, r * h + 1.5, length - 2, 1.5);
      c.fillStyle = "rgba(50,28,10,.42)";
      for (const wrap of [x, x + s]) c.fillRect(wrap, r * h, 1.8, h);
    }
    c.fillStyle = "rgba(50,28,10,.34)";
    c.fillRect(0, r * h, s, 1.6);
  }
});
const tiles = (feet, across, colors, joint) => () => picture(feet, 512, (c, s, rand) => {
  c.fillStyle = joint;
  c.fillRect(0, 0, s, s);
  const t = s / across;
  for (let i = 0; i < across * across; i++) {
    const x = (i % across) * t + 1.5, y = floor(i / across) * t + 1.5;
    c.fillStyle = colors[floor(rand() * colors.length)];
    c.fillRect(x, y, t - 3, t - 3);
    const glow = c.createLinearGradient(x, y, x + t, y + t);
    glow.addColorStop(0, "rgba(255,255,255,.14)");
    glow.addColorStop(1, "rgba(0,0,0,.05)");
    c.fillStyle = glow;
    c.fillRect(x, y, t - 3, t - 3);
  }
});
const cloth = (color, feet = 0.5) => () => picture(feet, 128, (c, s, rand) => {
  c.fillStyle = color;
  c.fillRect(0, 0, s, s);
  for (let y = 0; y < s; y += 4) {
    for (let x = 0; x < s; x += 4) {
      c.fillStyle = shade((x + y) % 8 === 0, 0.05 + rand() * 0.07);
      c.fillRect(x, y, 4, 4);
    }
  }
});
const speckle = (color, spots, feet = 3) => () => picture(feet, 512, (c, s, rand) => {
  c.fillStyle = color;
  c.fillRect(0, 0, s, s);
  for (let i = 0; i < 2600; i++) {
    c.fillStyle = spots[floor(rand() * spots.length)];
    c.globalAlpha = 0.1 + rand() * 0.25;
    c.fillRect(rand() * s, rand() * s, 1 + rand() * 3, 1 + rand() * 3);
  }
});

/** A small landscape for the wall: sky, sun and three rows of hills. */
const landscape = (top, low, sunColor, hills) => () => picture(1, 256, (c, s, rand) => {
  const air = c.createLinearGradient(0, 0, 0, s);
  air.addColorStop(0, top);
  air.addColorStop(0.7, low);
  c.fillStyle = air;
  c.fillRect(0, 0, s, s);
  c.fillStyle = sunColor;
  c.beginPath();
  c.ellipse(s * (0.3 + rand() * 0.4), s * 0.36, s * 0.07, s * 0.1, 0, 0, 7);
  c.fill();
  hills.forEach((color, i) => {
    const phase = rand() * 6;
    c.fillStyle = color;
    c.beginPath();
    c.moveTo(0, s);
    for (let x = 0; x <= s; x += 8) c.lineTo(x, s * (0.52 + i * 0.15) + sin(phase + (x / s) * (4 + i * 2)) * s * 0.07);
    c.lineTo(s, s);
    c.fill();
  });
});

/** Cream wool with worn brown patches. */
const mottled = () => picture(9, 512, (c, s, rand) => {
  c.fillStyle = "#ebe4d8";
  c.fillRect(0, 0, s, s);
  for (let i = 0; i < 70; i++) {
    const x = rand() * s, y = rand() * s, wide = 12 + rand() * 38;
    for (let k = 0; k < 70; k++) {
      c.fillStyle = ["#8a5f47", "#a67b61", "#6f4a38", "#c9ab95"][floor(rand() * 4)];
      c.globalAlpha = 0.25 + rand() * 0.55;
      const a = rand() * 2 * PI, out = rand() * wide, px = (x + cos(a) * out + s) % s, py = (y + sin(a) * out * 0.6 + s) % s;
      c.fillRect(px, py, 2 + rand() * 6, 1 + rand() * 3);
    }
  }
});
/** Shaggy squares, every other one cream. */
const patchwork = () => picture(6.4, 512, (c, s, rand) => {
  const t = s / 8, colors = ["#b5412a", "#2c4a78", "#8fa9bd", "#dba48c", "#8a6844", "#48699a"];
  for (let i = 0; i < 64; i++) {
    const x = i % 8, y = floor(i / 8);
    c.fillStyle = (x + y) % 2 ? "#f3eee4" : colors[floor(rand() * 6)];
    c.fillRect(x * t, y * t, t, t);
  }
  for (let i = 0; i < 9000; i++) {
    c.fillStyle = shade(rand() < 0.5, 0.05 + rand() * 0.1);
    c.fillRect(rand() * s, rand() * s, 1.5, 3 + rand() * 5);
  }
});
/** Big soft circles in watercolors on cream. */
const circles = () => picture(7, 1024, (c, s, rand) => {
  c.fillStyle = "#f1ede6";
  c.fillRect(0, 0, s, s);
  for (let j = 0; j < 5; j++) {
    for (let i = 0; i < 5; i++) {
      const x = (i + 0.3 + rand() * 0.4) * (s / 5), y = (j + 0.3 + rand() * 0.4) * (s / 5), r = s * (0.045 + rand() * 0.05);
      const glow = c.createRadialGradient(x, y, r * 0.2, x, y, r), color = ["233,181,150", "236,200,142", "176,180,192", "214,201,182", "231,190,178"][floor(rand() * 5)];
      glow.addColorStop(0, `rgba(${color},.55)`);
      glow.addColorStop(1, `rgba(${color},.95)`);
      c.fillStyle = glow;
      c.beginPath();
      c.arc(x, y, r, 0, 7);
      c.fill();
    }
  }
});
/** Six-sided tiles; the picture holds 2 by 2 of them so that it repeats without a seam. */
const hexagons = (feet, colors, joint) => () => {
  const map = picture(feet, 512, (c, s, rand) => {
    c.fillStyle = joint;
    c.fillRect(0, 0, s, s);
    const hex = (x, y, color) => {
      c.fillStyle = color;
      c.beginPath();
      for (let k = 0; k < 6; k++) c.lineTo(x + sin((k * PI) / 3) * (s / 4 / 0.866 - 5), y + cos((k * PI) / 3) * (s / 3 - 5));
      c.fill();
    };
    for (let j = 0; j < 2; j++) {
      for (let i = 0; i < 2; i++) {
        const x = (i + 0.25 + j * 0.5) * (s / 2), y = (j + 0.5) * (s / 2), color = colors[floor(rand() * colors.length)];
        for (const dx of [-s, 0, s]) for (const dy of [-s, 0, s]) hex(x + dx, y + dy, color);
      }
    }
  });
  map.repeat.y /= 1.732;
  return map;
};
const slanted = (make) => () => {
  const map = make();
  map.rotation = PI / 4;
  return map;
};
/** Rows of flowers and leaves, as on printed cotton or a woven rug. */
const floral = (ground, colors, feet, soft, n = 6) => () => picture(feet, 512, (c, s, rand) => {
  c.fillStyle = ground;
  c.fillRect(0, 0, s, s);
  const t = s / n;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x = (i + 0.5) * t, y = (j + 0.5) * t, big = (i + j) % 2 === 0;
      c.save();
      c.translate(x, y);
      c.rotate(rand() * 6);
      c.globalAlpha = soft;
      for (const [r, color] of big ? [[0.4, colors[0]], [0.28, colors[1]], [0.14, ground]] : [[0.26, colors[2]], [0.13, colors[0]]]) {
        c.fillStyle = color;
        for (let k = 0; k < 7; k++) {
          c.rotate((2 * PI) / 7);
          c.beginPath();
          c.ellipse(t * r * 0.55, 0, t * r * 0.5, t * r * 0.26, 0, 0, 7);
          c.fill();
        }
      }
      c.restore();
    }
  }
  for (let i = 0; i < 2600; i++) {
    c.fillStyle = rand() < 0.5 ? ground : colors[floor(rand() * 3)];
    c.globalAlpha = 0.35 * soft;
    c.fillRect(rand() * s, rand() * s, 2 + rand() * 4, 2);
  }
});
const reeds = () => picture(1.2, 256, (c, s, rand) => {
  for (let y = 0; y < s; y += 8) {
    const tone = rand();
    c.fillStyle = `rgb(${floor(150 + tone * 50)},${floor(98 + tone * 42)},${floor(45 + tone * 30)})`;
    c.fillRect(0, y, s, 7);
    c.fillStyle = "rgba(60,32,10,.55)";
    c.fillRect(0, y + 7, s, 1.5);
  }
  c.fillStyle = "rgba(70,40,15,.5)";
  for (let x = 0; x < s; x += 64) c.fillRect(x, 0, 3, s);
});
/** Night sky with planets and stars, once around. */
const space = () => picture(1, 1024, (c, s, rand) => {
  c.fillStyle = "#1d2a5c";
  c.fillRect(0, 0, s, s);
  const dot = (x, y, r, color) => { c.fillStyle = color; c.beginPath(); c.ellipse(x, y, r * 0.55, r, 0, 0, 7); c.fill(); };
  for (let i = 0; i < 260; i++) dot(rand() * s, rand() * s, 2 + rand() * 5, "#dfe7ff");
  for (let i = 0; i < 34; i++) {
    const x = 30 + rand() * (s - 60), y = 60 + rand() * (s - 120), r = 22 + rand() * 34;
    dot(x, y, r, ["#f2a541", "#e4573d", "#57b8d9", "#f4e3b2", "#8f6bd1", "#7cc18a"][i % 6]);
    dot(x - r * 0.15, y - r * 0.3, r * 0.35, "rgba(255,255,255,.35)");
  }
});
const ledger = () => picture(3, 512, (c, s, rand) => {
  c.fillStyle = "#8d8980";
  c.fillRect(0, 0, s, s);
  for (let y = 0; y < s;) {
    const h = 26 + rand() * 34;
    for (let x = -rand() * 60; x < s;) {
      const w = 50 + rand() * 110, tone = floor(178 + rand() * 60);
      c.fillStyle = `rgb(${tone},${tone - 5},${tone - 14})`;
      c.fillRect(x + 2, y + 2, w - 4, h - 4);
      x += w;
    }
    y += h;
  }
});

const plaster = (color) => () => picture(4, 128, (c, s, rand) => {
  c.fillStyle = color;
  c.fillRect(0, 0, s, s);
  for (let i = 0; i < 600; i++) {
    c.fillStyle = shade(rand() < 0.5, 0.015 + rand() * 0.02);
    c.fillRect(rand() * s, rand() * s, 2 + rand() * 4, 2 + rand() * 4);
  }
});

const SURFACES = {
  patchwork: { map: patchwork, roughness: 1, bump: 0.025 },
  quilt: { map: cloth("#55555c", 0.9), roughness: 0.95, bump: 0.02 },
  moss: { map: cloth("#4c5c4f"), roughness: 0.95, bump: 0.02 },
  sage: { map: cloth("#7f9490"), roughness: 0.95, bump: 0.02 },
  coral: { map: cloth("#d9705c"), roughness: 0.95, bump: 0.02 },
  cherry: { map: cloth("#a92f2f"), roughness: 0.95, bump: 0.02 },
  pine: { color: "#2f5a3a", roughness: 0.85 },
  bulb: { color: "#ffe9b0", emissive: "#ffd27a", emissiveIntensity: 2.4 },
  hextile: { map: hexagons(2, ["#33373d", "#2b2f35", "#3a3e45"], "#15171a"), roughness: 0.36, bump: 0.04, envMapIntensity: 1.1 },
  graytile: { map: tiles(4, 2, ["#d3d1ce", "#cbc9c6", "#dad8d5"], "#b3b0ac"), roughness: 0.28, bump: 0.035, envMapIntensity: 1.1 },
  stonetile: { map: slanted(tiles(7, 4, ["#d2cbbf", "#c6beb1", "#dad4c9", "#cdc4b5"], "#8f877b")), roughness: 0.38, bump: 0.04 },
  brick: { map: tiles(2, 3, ["#eef0ee", "#e6e9e7", "#f4f5f3"], "#b9bdbb"), roughness: 0.22, bump: 0.035, envMapIntensity: 1.1 },
  wallpaper: { map: floral("#46584c", ["#d9c89a", "#7f9684", "#93a894"], 2.2, 0.95, 6), roughness: 0.9 },
  denim: { map: cloth("#34466f"), roughness: 0.95, bump: 0.02 },
  haze: { map: cloth("#9fb0cc"), roughness: 0.95, bump: 0.02 },
  teal: { map: cloth("#35565a", 0.4), roughness: 1, bump: 0.02 },
  granite: { map: speckle("#cfcac2", ["#4a4643", "#8c857c", "#f3f0ea"]), roughness: 0.18, bump: 0.015, envMapIntensity: 1.2 },
  mocha: { color: "#2e2523", roughness: 0.38 },
  honey: { map: wood("#9a5528"), roughness: 0.38, bump: 0.02 },
  chestnut: { map: wood("#54382b", 0.2), roughness: 0.42, bump: 0.02 },
  circles: { map: circles, roughness: 1, bump: 0.015 },
  persian: { map: floral("#e6e0d2", ["#4a4240", "#8a7a70", "#2f2b2c"], 3, 0.6, 12), roughness: 1, bump: 0.02 },
  sketch: { map: floral("#f3ede0", ["#b5aa9c", "#ded4c4", "#cbbfae"], 2.6, 0.4, 8), roughness: 0.95, bump: 0.02 },
  graphite: { color: "#45454a", roughness: 0.5 },
  bronze: { map: cloth("#8a6f4e"), roughness: 0.8, bump: 0.02 },
  rose: { map: cloth("#dba093"), roughness: 0.9, bump: 0.02 },
  stars: { map: floral("#27395f", ["#3d6b62", "#c9b48a", "#4c679c"], 2, 0.6, 6), roughness: 0.95, bump: 0.02 },
  stripes: { map: () => picture(0.5, 64, (c, s) => { c.fillStyle = "#f2f0ec"; c.fillRect(0, 0, s, s); c.fillStyle = "#3a4256"; c.fillRect(0, 0, s, s * 0.45); }), roughness: 0.95 },
  terracotta: { color: "#b07a63", roughness: 0.9 },
  midnight: { color: "#262d38", roughness: 0.88 },
  reeds: { map: reeds, roughness: 0.88, bump: 0.035 },
  blockprint: { map: floral("#f0dccb", ["#c4674f", "#8f9d7c", "#d58a6e"], 2.4, 0.85, 10), roughness: 0.95, bump: 0.02 },
  oriental: { map: floral("#ebe6dd", ["#a99a8d", "#cfc4b8", "#b9aba0"], 4, 0.55, 14), roughness: 1, bump: 0.02 },
  fern: { map: cloth("#2c5a38"), roughness: 0.95, bump: 0.02 },
  espresso: { map: wood("#3a231c", 0.2), roughness: 0.42, bump: 0.02 },
  birch: { map: wood("#dcb98a"), roughness: 0.52, bump: 0.02 },
  cartblue: { color: "#2f4d6e", roughness: 0.48 },
  mottled: { map: mottled, roughness: 1, bump: 0.02 },
  space: { map: space, roughness: 0.8 },
  ledger: { map: ledger, roughness: 0.85, bump: 0.04 },
  tentroof: { color: "#2c4fb3", roughness: 0.75 },
  forest: { color: "#46564a", roughness: 0.55 },
  forestdark: { color: "#35433a", roughness: 0.7 },
  camel: { map: cloth("#a5683c"), roughness: 0.85, bump: 0.02 },
  taupe: { map: cloth("#a39b90"), roughness: 0.95, bump: 0.02 },
  biscuit: { map: cloth("#cbb48f", 0.8), roughness: 0.95, bump: 0.02 },
  emerald: { map: cloth("#2f7a62"), roughness: 0.8, bump: 0.02 },
  mat: { map: cloth("#3b3c40", 0.4), roughness: 1, bump: 0.025 },
  wicker: { map: cloth("#c08a4a", 0.35), roughness: 0.8, bump: 0.03 },
  art0: { map: landscape("#f3c9a0", "#fbe9cf", "#e2703a", ["#9db8b0", "#5d8a86", "#2f5559"]), roughness: 0.55 },
  art1: { map: landscape("#9cc6de", "#f3efdf", "#fff6d8", ["#a9bf84", "#d9a441", "#7c5a35"]), roughness: 0.55 },
  art2: { map: landscape("#38507d", "#e6a08c", "#ffe3b0", ["#7a5d86", "#4b3d68", "#271f3d"]), roughness: 0.55 },
  wall: { map: plaster("#f3f0ea"), roughness: 0.94, bump: 0.01 },
  trim: { color: "#ffffff", roughness: 0.52 },
  plinth: { color: "#d4d0c8", roughness: 0.88 },
  planks: { map: planks(["#c99e6c", "#c2955f", "#d0a878", "#bd8f5b", "#c79a66"]), roughness: 0.38, bump: 0.035, envMapIntensity: 1.05 },
  cream: { map: tiles(4, 4, ["#e9e2cd", "#e5ddc6", "#ece6d4"], "#cfc6ad"), roughness: 0.24, bump: 0.03, envMapIntensity: 1.1 },
  bluetile: { map: tiles(3, 6, ["#7f9fc6", "#7596bf", "#88a7cc"], "#c4d2e4"), roughness: 0.2, bump: 0.03, envMapIntensity: 1.15 },
  concrete: { map: speckle("#a3a5a8", ["#7c7f84", "#c9cbce"], 6), roughness: 0.78, bump: 0.025 },
  oak: { map: wood("#c89a5c"), roughness: 0.46, bump: 0.02 },
  walnut: { map: wood("#70482a", 0.2), roughness: 0.38, bump: 0.02 },
  lacquer: { color: "#f6f4ef", roughness: 0.26, envMapIntensity: 1.15 },
  greige: { color: "#cfc6b8", roughness: 0.45 },
  marble: { map: speckle("#3b3d43", ["#6e727b", "#1f2024", "#8f939c"]), roughness: 0.14, bump: 0.012, envMapIntensity: 1.25 },
  quartz: { map: speckle("#efece6", ["#d5d0c6", "#ffffff"]), roughness: 0.18, bump: 0.01, envMapIntensity: 1.2 },
  stone: { map: speckle("#dcd6cb", ["#c2baac", "#f0ece4"], 2), roughness: 0.8, bump: 0.03 },
  linen: { map: cloth("#f7f4ee"), roughness: 0.95, bump: 0.02 },
  pillow: { map: cloth("#ffffff"), roughness: 0.95, bump: 0.015 },
  navy: { map: cloth("#3f5f8f"), roughness: 0.95, bump: 0.02 },
  sand: { map: cloth("#d9c6a5"), roughness: 0.95, bump: 0.02 },
  wine: { map: cloth("#8c3b3a"), roughness: 0.95, bump: 0.02 },
  sofa: { map: cloth("#8d99ad"), roughness: 0.95, bump: 0.022 },
  sofaseat: { map: cloth("#a3aec0"), roughness: 0.95, bump: 0.022 },
  mustard: { map: cloth("#e0a63c"), roughness: 0.95, bump: 0.02 },
  charcoal: { map: cloth("#3a4150"), roughness: 0.9, bump: 0.02 },
  rug: { map: cloth("#4c5c80", 0.4), roughness: 1, bump: 0.025 },
  rugedge: { map: cloth("#e4dac6", 0.4), roughness: 1, bump: 0.025 },
  ceramic: { color: "#ffffff", roughness: 0.1, envMapIntensity: 1.2 },
  water: { color: "#9fdcf5", roughness: 0.04, envMapIntensity: 1.3 },
  pondwater: { color: "#2b7a8c", roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.68, depthWrite: false, envMapIntensity: 1.5 },
  pondbasin: { color: "#153a47", roughness: 0.9 },
  riverstone: { color: "#7d7a74", roughness: 0.85 },
  goldfish: { color: "#f97316", roughness: 0.25, emissive: "#ea580c", emissiveIntensity: 0.18 },
  minnow: { color: "#fda4af", roughness: 0.3, emissive: "#fb7185", emissiveIntensity: 0.15 },
  foam: { color: "#f0f9ff", roughness: 0.3, emissive: "#bae6fd", emissiveIntensity: 0.22, transparent: true, opacity: 0.9 },
  waterfall: { color: "#bae6fd", roughness: 0.06, emissive: "#38bdf8", emissiveIntensity: 0.28, transparent: true, opacity: 0.88, envMapIntensity: 1.5 },
  steel: { color: "#c3c8ce", roughness: 0.28, metalness: 0.78, envMapIntensity: 1.35 },
  chrome: { color: "#eef1f4", roughness: 0.1, metalness: 0.92, envMapIntensity: 1.4 },
  brass: { color: "#c9a04e", roughness: 0.26, metalness: 0.82, envMapIntensity: 1.35 },
  black: { color: "#17191e", roughness: 0.35 },
  gloss: { color: "#0c0e12", roughness: 0.08, envMapIntensity: 1.2 },
  screen: { color: "#17386b", roughness: 0.1, emissive: "#3c7ad6", emissiveIntensity: 0.7 },
  rubber: { color: "#1d1f23", roughness: 0.85 },
  carpaint: { color: "#b3202c", roughness: 0.16, metalness: 0.28, envMapIntensity: 1.35 },
  leaf: { color: "#4d8b45", roughness: 0.68, side: THREE.DoubleSide },
  clay: { color: "#c8744d", roughness: 0.8 },
  soil: { color: "#4a3426", roughness: 1 },
  flame: { color: "#ffb13d", emissive: "#ff8a1f", emissiveIntensity: 2.2 },
  headlight: { color: "#ffffff", emissive: "#ffffff", emissiveIntensity: 0.5, roughness: 0.1 },
  taillight: { color: "#d32030", emissive: "#d32030", emissiveIntensity: 0.5, roughness: 0.2 },
  shade: { color: "#f4ead6", roughness: 0.9 },
  shadelit: { color: "#ffe2a0", emissive: "#ffc65c", emissiveIntensity: 1.5 },
  ring: { color: "#34d399", emissive: "#34d399", emissiveIntensity: 0.8 },
  ringoff: { color: "#6b7280", roughness: 0.8 },
  glass: { color: "#bfe4f7", roughness: 0.04, metalness: 0.15, transparent: true, opacity: 0.26, depthWrite: false, envMapIntensity: 1.4 },
};
const surfaces = new Map();
/** A surface by its name above, or a plain color such as "#ff8800". */
function surface(name) {
  if (!surfaces.has(name)) {
    const { map, bump, ...look } = SURFACES[name] || { color: name, roughness: 0.6 };
    const tex = map ? map() : null;
    // Reuse the procedural texture as a bumpMap (zero extra GPU memory) for tactile wood/tile/fabric depth
    surfaces.set(
      name,
      new THREE.MeshStandardMaterial({
        ...look,
        ...(tex && { map: tex }),
        ...(tex && bump && { bumpMap: tex, bumpScale: bump }),
      })
    );
  }
  return surfaces.get(name);
}
function dropSurfaces() {
  surfaces.forEach((m) => {
    if (m.bumpMap && m.bumpMap !== m.map) m.bumpMap.dispose();
    m.map?.dispose();
    m.dispose();
  });
  surfaces.clear();
}

/* ---------- Shapes: all stand on height `y`, centered on x and z ---------- */
function solid(geometry, name, x = 0, y = 0, z = 0, turn = [0, 0, 0]) {
  const mesh = new THREE.Mesh(geometry, surface(name));
  mesh.position.set(x, y, z);
  mesh.rotation.set(...turn);
  mesh.castShadow = name !== "glass";
  mesh.receiveShadow = true;
  return mesh;
}

/** Surface coordinates in feet, with the grain along each side's longer edge. */
function measure(geometry, sizes, perSide, start) {
  const { position, uv } = geometry.attributes;
  [["z", "y"], ["x", "z"], ["x", "y"]].forEach(([a, b], pair) => {
    const flip = sizes[a] < sizes[b];
    for (let i = pair * 2 * perSide; i < (pair * 2 + 2) * perSide; i++) {
      const p = { x: position.getX(i), y: position.getY(i), z: position.getZ(i) };
      uv.setXY(i, p[flip ? b : a] + start, p[flip ? a : b] + start * 0.37);
    }
  });
}

/** A box with rounded edges of radius `r`. */
function box(w, h, d, name, x = 0, z = 0, y = 0, r = 0.06, turn) {
  const soft = min(r, w / 2, h / 2, d / 2), steps = soft < 0.02 ? 1 : soft < 0.15 ? 3 : 7;
  const geometry = steps === 1 ? new THREE.BoxGeometry(w, h, d) : new THREE.BoxGeometry(1, 1, 1, steps, steps, steps);
  if (steps > 1) {
    const { position, normal } = geometry.attributes, p = new THREE.Vector3(), n = new THREE.Vector3(), half = 0.5 / steps;
    for (let i = 0; i < position.count; i++) {
      p.fromBufferAttribute(position, i);
      n.set(p.x - sign(p.x) * half, p.y - sign(p.y) * half, p.z - sign(p.z) * half).normalize();
      position.setXYZ(i, sign(p.x) * (w / 2 - soft) + n.x * soft, sign(p.y) * (h / 2 - soft) + n.y * soft, sign(p.z) * (d / 2 - soft) + n.z * soft);
      normal.setXYZ(i, n.x, n.y, n.z);
    }
  }
  measure(geometry, { x: w, y: h, z: d }, (steps + 1) ** 2, x * 1.7 + z * 2.3 + y);
  return solid(geometry, name, x, y + h / 2, z, turn);
}
const tube = (top, bottom, h, name, x = 0, z = 0, y = 0, turn) => solid(new THREE.CylinderGeometry(top, bottom, h, 28), name, x, y + h / 2, z, turn);
const ball = (r, name, x = 0, z = 0, y = 0, squash = 1) => {
  const mesh = solid(new THREE.SphereGeometry(r, 24, 16), name, x, y + r * squash, z);
  mesh.scale.y = squash;
  return mesh;
};
/** A turned shape from [radius, height] points. */
const lathe = (points, name, x = 0, z = 0, y = 0) => solid(new THREE.LatheGeometry(points.map(([r, h]) => new THREE.Vector2(r, h)), 32), name, x, y, z);
/** A stuffed cushion lying flat: full in the middle, thin at the seams. */
function cushion(w, h, d, name, x = 0, z = 0, y = 0, turn) {
  const geometry = new THREE.SphereGeometry(1, 28, 16), { position, uv } = geometry.attributes, square = (v) => sign(v) * abs(v) ** 0.42;
  for (let i = 0; i < position.count; i++) {
    const px = position.getX(i), py = position.getY(i), pz = position.getZ(i), rim = max(1e-6, Math.hypot(px, pz)), out = rim ** 0.55;
    const qx = square(px / rim) * out, qz = square(pz / rim) * out;
    position.setXYZ(i, (qx * w) / 2, (sign(py) * abs(py) ** 0.8 * h) / 2, (qz * d) / 2);
    uv.setXY(i, (qx * w) / 2, (qz * d) / 2);
  }
  geometry.computeVertexNormals();
  return solid(geometry, name, x, y + h / 2, z, turn);
}
/** A flat outline of [x, y] points pushed out to depth `d`, with soft edges. */
function cut(points, d, name, x = 0, z = 0, y = 0, turn, bevel = 0.08) {
  const outline = new THREE.Shape(points.map(([a, b]) => new THREE.Vector2(a, b)));
  const geometry = new THREE.ExtrudeGeometry(outline, { depth: d - 2 * bevel, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 12 });
  geometry.translate(0, 0, -d / 2 + bevel);
  return solid(geometry, name, x, y, z, turn);
}
/** A flat floor whose pattern runs on from room to room. */
function slab(x, y, w, d, name, up = 0) {
  const geometry = new THREE.PlaneGeometry(w, d), { position, uv } = geometry.attributes;
  for (let i = 0; i < position.count; i++) uv.setXY(i, x + w / 2 + position.getX(i), -(y + d / 2) + position.getY(i));
  const mesh = solid(geometry, name, x + w / 2, up, y + d / 2, [-PI / 2, 0, 0]);
  mesh.castShadow = false;
  return mesh;
}
/** A round bar that bends through [x, y, z] points. */
const bend = (points, r, name) => solid(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), 40, r, 10), name);
/** A framed picture whose back is toward the top of the plan. */
const framed = (w, h, name, y) => [box(w + 0.3, h + 0.3, 0.12, "walnut", 0, 0, y - 0.15, 0.03), box(w + 0.02, h + 0.02, 0.04, "trim", 0, 0.06, y - 0.01, 0), solid(new THREE.PlaneGeometry(w - 0.3, h - 0.3), name, 0, y + h / 2, 0.09)];
/** Gathered cloth from height `low` to `high`, `w` wide. */
const curtain = (w, low, high) => Array.from({ length: 6 }, (_, i) => tube(w / 9, w / 7, high - low, "linen", ((i + 0.5) / 6 - 0.5) * w, i % 2 ? 0.05 : -0.05, low));
const placed = (parts, x, z, turn = 0) => group(parts, { pos: [x, 0, z], rot: [0, (-turn * PI) / 180, 0] });

/** Joins everything made of the same surface, so the whole house takes a few dozen draw calls instead of a thousand. */
function join(root) {
  root.updateMatrixWorld(true);
  const kinds = new Map(), inverse = root.matrixWorld.clone().invert(), v = new THREE.Vector3(), turn = new THREE.Matrix3();
  root.traverse((m) => {
    if (!m.isMesh) return;
    const key = `${m.material.uuid}${m.castShadow}`;
    if (!kinds.has(key)) kinds.set(key, []);
    kinds.get(key).push(m);
  });
  const joined = [...kinds.values()].map((meshes) => {
    const points = meshes.reduce((n, m) => n + m.geometry.attributes.position.count, 0);
    const corners = meshes.reduce((n, m) => n + (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count), 0);
    const pos = new Float32Array(points * 3), nor = new Float32Array(points * 3), uvs = new Float32Array(points * 2), index = new Uint32Array(corners);
    let at = 0, next = 0;
    for (const m of meshes) {
      const { position, normal, uv } = m.geometry.attributes, order = m.geometry.index, matrix = inverse.clone().multiply(m.matrixWorld);
      turn.getNormalMatrix(matrix);
      for (let i = 0; i < position.count; i++) {
        v.fromBufferAttribute(position, i).applyMatrix4(matrix).toArray(pos, (at + i) * 3);
        v.fromBufferAttribute(normal, i).applyMatrix3(turn).normalize().toArray(nor, (at + i) * 3);
        uvs.set([uv.getX(i), uv.getY(i)], (at + i) * 2);
      }
      const count = order ? order.count : position.count;
      for (let i = 0; i < count; i++) index[next++] = at + (order ? order.getX(i) : i);
      at += position.count;
      m.geometry.dispose();
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geometry.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
    geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
    const whole = new THREE.Mesh(geometry, meshes[0].material);
    whole.castShadow = meshes[0].castShadow;
    whole.receiveShadow = true;
    return whole;
  });
  root.clear();
  if (joined.length) root.add(...joined);
  return root;
}

export { THREE, group, dice, picture, surface, dropSurfaces, box, tube, ball, lathe, cushion, cut, slab, bend, framed, curtain, placed, join, PI, sin, cos };
