import { escapeHtml } from "./core.js";

/* Trash pickup on the family calendar: a card on pickup day and reminders on other days, from config/pickup.yaml.
   Checking one off hides it on every screen. */

const binSvg = (x, body, lid, mark) => `
  <g transform="translate(${x} 0)">
    <path d="M4 13h22l-2 25a3 3 0 0 1-3 2.7H9a3 3 0 0 1-3-2.7z" fill="${body}"/>
    <rect x="2" y="8" width="26" height="5.5" rx="2" fill="${lid}"/>
    <rect x="11" y="5" width="8" height="4" rx="1.5" fill="${lid}"/>
    <circle cx="9" cy="41" r="2.6" fill="#0b1120"/><circle cx="21" cy="41" r="2.6" fill="#0b1120"/>
    ${mark}
  </g>`;
const RIBS = '<path d="M11 18l.8 16M15 18v16M19 18l-.8 16" stroke="#cbd5e1" stroke-opacity=".55" stroke-width="1.6" stroke-linecap="round"/>';
const ARROWS = `<g fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
    <path d="M12 23.5l3-4.5 3 4.5M20 26l2 4-4.5 1.5M13 31.5H9l1.2-5"/></g>`;
const RECYCLING = binSvg(32, "#2563eb", "#60a5fa", ARROWS);

const BINS_SVG = `<svg viewBox="0 0 62 46" aria-hidden="true">${binSvg(0, "#475569", "#94a3b8", RIBS)}${RECYCLING}</svg>`;

/* A box squashed by an arrow, on its way into the recycling bin */
const CRUSH_SVG = `<svg viewBox="0 0 62 46" aria-hidden="true">
  <path d="M14 4v13m-5-5l5 5 5-5" fill="none" stroke="#fbbf24" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M3 27l4-5h14l4 5z" fill="#e0b07a"/>
  <rect x="2" y="27" width="24" height="7" rx="1" fill="#c08a4e"/>
  <rect x="1" y="36" width="26" height="4" rx="1" fill="#a87440"/>
  <path d="M11.5 22h5v12h-5z" fill="#f3dcb8" fill-opacity=".7"/>
  ${RECYCLING}</svg>`;

const CHECK_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

const cardHtml = (key, picture, title, text, cls, failed) => `
  <div class="pickup-card ${cls}">
    ${picture}
    <div class="pickup-words"><div class="pickup-title">${title}</div><div class="pickup-text">${failed ? "Couldn't save, try again" : text}</div></div>
    <button class="pickup-check" data-pickup="${key}" data-done="1" aria-label="Mark done and hide: ${title}">${CHECK_SVG}</button>
  </div>`;

const hourText = (hour) => `${hour % 12 || 12} ${hour < 12 ? "AM" : "PM"}`;

/* What to show at the top of one day's column; "" on most days. `key` is the day as YYYY-MM-DD, `pickup` and `nudges`
   the schedule (day 0 = Sunday), `done` the days checked off, `undo` the day just checked off and `failed` the day
   that could not be saved. */
function pickupHtml(day, now, key, { pickup = null, nudges = [], done = [], undo = null, failed = null } = {}) {
  const isToday = day.toDateString() === now.toDateString();
  const hour = now.getHours();
  const isPickup = pickup && day.getDay() === pickup.day && !(isToday && hour >= pickup.hour);
  const nudge = isToday && nudges.find((n) => n.day === day.getDay() && hour >= n.hour);
  if (!isPickup && !nudge) return "";
  if (done.includes(key)) {
    if (undo !== key) return "";
    return `<div class="pickup-card is-done"><span>Done</span><button class="pickup-undo" data-pickup="${key}" data-done="">Undo</button></div>`;
  }
  if (isPickup) return cardHtml(key, BINS_SVG, escapeHtml(pickup.title), `Pickup at ${hourText(pickup.hour)}`, "", failed === key);
  return cardHtml(key, CRUSH_SVG, escapeHtml(nudge.title), escapeHtml(nudge.text), "is-nudge", failed === key);
}

export { pickupHtml };
