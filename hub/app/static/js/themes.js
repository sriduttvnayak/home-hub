/* Hourly storybook themes for a child's to-do square. All drawings here are original.
   For a private version, config/logos (never committed) can hold princess-<id>.png to replace a drawing and
   princess-names.json, such as {"ice": "My name"}, to replace a title. */

const art = (body) => `<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

const THEMES = [
  { id: "ice", title: "Snow Queen", color: "#a5e8ff", from: "#1c4f80", to: "#10233f", // snowflake
    art: art('<path d="M32 6v52M9.5 19l45 26M54.5 19l-45 26M25 10l7 7 7-7M25 54l7-7 7 7M10 28l9-3-2-9M54 36l-9 3 2 9M54 28l-9-3 2-9M10 36l9 3-2 9"/>') },
  { id: "ocean", title: "Sea Princess", color: "#5eead4", from: "#0f6573", to: "#3b2160", // seashell
    art: art('<path d="M32 54C14 48 6 34 9 23c2-8 11-8 13-3 0-9 5-12 10-12s10 3 10 12c2-5 11-5 13 3 3 11-5 25-23 31Z"/><path d="M32 54V10M32 54 22 20M32 54l10-34M32 54 11 30M32 54l21-24M24 55h16"/>') },
  { id: "rose", title: "Rose Princess", color: "#fcd34d", from: "#7a5310", to: "#5c1230", // rose
    art: art('<path d="M32 34c-9 0-14-5-14-12 0-8 6-13 14-13s14 5 14 13c0 7-5 12-14 12Z"/><path d="M32 27c-4 0-6-2-6-5s2-5 6-5c5 0 8 3 8 7M18 22c4 0 6 8 14 12M46 22c-2 6-7 11-14 12M32 34v22M32 48c-6 0-10-3-11-8 6 0 10 3 11 8ZM32 53c5 0 9-3 10-8-6 0-9 3-10 8Z"/>') },
  { id: "slipper", title: "Glass Slipper Princess", color: "#bfdbfe", from: "#3b5fb0", to: "#23214f", // glass slipper
    art: art('<path d="M8 22c6 2 10 8 16 14 7 7 17 8 30 9 3 0 4 5 0 5H34c-8 0-13-4-17-11l-3 11h-3l1-15c0-5-2-9-4-13Z"/><path d="M44 12v10M39 17h10M55 24v6M52 27h6M30 8v6M27 11h6"/>') },
  { id: "lantern", title: "Lantern Princess", color: "#fde68a", from: "#6a3aa0", to: "#2b1a4d", // floating lanterns
    art: art('<path d="M20 20h18l4 22H16l4-22ZM22 20c0-6 14-6 14 0M22 42v5h14v-5M29 28c-4 5-3 9 0 9s4-4 0-9ZM48 8h9l2 11H46l2-11ZM48 19v3h9v-3M9 6h6l2 8H7l2-8Z"/>') },
  { id: "apple", title: "Apple Princess", color: "#fca5a5", from: "#234a9c", to: "#6b1524", // red apple
    art: art('<path d="M32 22c-5-5-21-5-21 11 0 12 9 23 15 23 3 0 4-2 6-2s3 2 6 2c6 0 15-11 15-23 0-16-16-16-21-11ZM32 22c0-6 1-10 5-14M36 14c3-6 9-7 14-5-2 6-8 8-14 5M19 33c0-4 2-6 5-7"/>') },
  { id: "lamp", title: "Desert Princess", color: "#5ff0e0", from: "#0b6b74", to: "#5b3a0c", // desert lamp and stars
    art: art('<path d="M14 36c8 0 9-6 18-6s12 4 24-4c-2 12-10 20-22 20s-20-4-20-10ZM14 36c-8-4-8 8 4 7M26 30c0-6 12-6 12 0M32 25v-4M26 46l-4 8h22l-4-8M46 8l1.5 4.5L52 14l-4.5 1.5L46 20l-1.5-4.5L40 14l4.5-1.5L46 8ZM14 14v6M11 17h6"/>') },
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
