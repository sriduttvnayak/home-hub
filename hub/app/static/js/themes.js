/* Hourly storybook themes for a child's to-do square. All drawings here are original.
   Your own picture replaces a drawing if saved as config/logos/princess-<id>.png (private, never committed). */

import { SCENES } from "./scenes.js";

const THEMES = [
  { id: "ice", color: "#a5e8ff", from: "#1c4f80", to: "#10233f", art: SCENES.ice },
  { id: "ocean", color: "#5eead4", from: "#0f6573", to: "#3b2160", art: SCENES.ocean },
  { id: "rose", color: "#fcd34d", from: "#7a5310", to: "#5c1230", art: SCENES.rose },
  { id: "slipper", color: "#bfdbfe", from: "#3b5fb0", to: "#23214f", art: SCENES.slipper },
  { id: "lantern", color: "#fde68a", from: "#6a3aa0", to: "#2b1a4d", art: SCENES.lantern },
  { id: "apple", color: "#fca5a5", from: "#234a9c", to: "#6b1524", art: SCENES.apple },
  { id: "lamp", color: "#5ff0e0", from: "#0b6b74", to: "#5b3a0c", art: SCENES.lamp },
  { id: "mountain", color: "#ffd166", from: "#2b5c9e", to: "#4a2a5e", art: SCENES.mountain },
];

/* Every theme appears once per round, in a random order. The order depends only on the hour, so the iPad and
   phones agree without asking the server, and no theme shows twice in a row. */
function roundOrder(round) {
  const order = THEMES.map((_, i) => i);
  let seed = (round * 2654435761 + 12345) >>> 0;
  for (let i = order.length - 1; i > 0; i--) {
    seed = (Math.imul(seed ^ (seed >>> 15), 2246822519) + 3266489917) >>> 0;
    const j = seed % (i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

function themeForHour(date = new Date()) {
  const hour = Math.floor(date.getTime() / 3600000);
  const round = Math.floor(hour / THEMES.length);
  const order = roundOrder(round);
  const last = roundOrder(round - 1);
  // Only the first two may be swapped, so the last of any round is always its unswapped last
  if (order[0] === last[last.length - 1]) [order[0], order[1]] = [order[1], order[0]];
  return THEMES[order[hour % THEMES.length]];
}

export { THEMES, themeForHour };
