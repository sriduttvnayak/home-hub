/* Picture routine chart for a young child: tap a card when it is done.
   The card then locks for a while (LOCK_S in routine_service.py); after that a tap undoes it.
   For grown-ups: hold a locked card for 3 seconds to undo a mistaken tap; the hub checks the parent PIN, if one is set. */

const DOUBLE_TAP_MS = 700; // small fingers often tap twice; the second tap must not undo the first
const HOLD_MS = 3000; // nothing on screen hints at the hold, so a child does not find it by watching
const ASK_MS = 8000;
const KEY_LETTERS = { 2: "ABC", 3: "DEF", 4: "GHI", 5: "JKL", 6: "MNO", 7: "PQRS", 8: "TUV", 9: "WXYZ" };
const PIN_MS = 30000; // the keypad closes after this long without a key
let shown = null; // every routine, also the one not on the page
let view = null; // id of the routine on the page; null shows them all
let chosen = null; // picked by hand, until the page is left or the time of day switches
let builds = 0;
let stage = null; // the 3D pictures, once loaded; until then, or where 3D is missing, the emoji shows
let loading = null;
let open = false;
let unlockTimer = null;
let switchTimer = null;

const isLocked = (step) => Boolean(step.done && step.lockedUntil > Date.now());

const onPage = () => shown.routines.filter((r) => !view || r.id === view);

const PETALS = ["#ff8fb8", "#ffb35c", "#ffe066", "#7ee0a1", "#6fd3f7", "#8fa8ff", "#c79bff", "#ff9e9e"];

/** One petal per step, colored in as steps are finished; the flower smiles when all are done. */
function flowerSvg(total, done) {
  const width = Math.min(9, 50 / total);
  const petals = Array.from({ length: total }, (_, i) =>
    `<ellipse cx="32" cy="15" rx="${width}" ry="13" transform="rotate(${(360 / total) * i} 32 32)" ${
      i < done ? `fill="${PETALS[i % PETALS.length]}"` : 'fill="#fff" fill-opacity="0.22"'}/>`);
  const smile = done === total ? '<path d="M27.5 33.5q4.5 5 9 0" fill="none" stroke="#7a4a00" stroke-width="2" stroke-linecap="round"/><circle cx="28.5" cy="29.5" r="1.5" fill="#7a4a00"/><circle cx="35.5" cy="29.5" r="1.5" fill="#7a4a00"/>' : "";
  return `<svg viewBox="0 0 64 64" aria-hidden="true">${petals.join("")}<circle cx="32" cy="32" r="9.5" fill="#ffd84d"/>${smile}</svg>`;
}

function make(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text != null) el.textContent = text;
  return el;
}

function paint(root) {
  onPage().forEach((routine, r) => {
    const panel = root.children[r];
    const done = routine.steps.filter((s) => s.done).length;
    const all = done === routine.steps.length;
    panel.className = `routine-panel routine-${routine.id} ${routine.steps.length > 6 ? "is-long" : ""} ${all ? "is-complete" : ""}`;
    panel.querySelector(".routine-cheer").textContent = all ? "All done! 🎉" : "";
    const flower = panel.querySelector(".routine-flower");
    flower.innerHTML = flowerSvg(routine.steps.length, done);
    flower.setAttribute("aria-label", `${done} of ${routine.steps.length} done`);
    routine.steps.forEach((step, i) => {
      const card = panel.querySelector(".routine-cards").children[i];
      card.className = `routine-card ${step.done ? "is-done" : ""}`;
      if (stage) stage.setDone(step.id, step.done);
      card.setAttribute("aria-pressed", String(step.done));
      card.setAttribute("aria-disabled", String(isLocked(step))); // not `disabled`, which would also block the hold
    });
  });
  // Paint again when the next card unlocks
  clearTimeout(unlockTimer);
  const waits = shown.routines.flatMap((r) => r.steps).filter((s) => s.done).map((s) => s.lockedUntil - Date.now()).filter((ms) => ms > 0);
  if (waits.length) unlockTimer = setTimeout(() => paint(root), Math.min(...waits) + 50);
}

/** Swap each emoji for its 3D picture. The 3D library is only fetched the first time the chart is opened. */
async function load3d(root) {
  const mine = builds;
  const [{ createStage }, { loadArt }] = await Promise.all([import("./routine3d.js"), import("./routine-models.js")]);
  const art = await loadArt();
  if (mine !== builds) return; // the other routine was opened meanwhile, and loads its own
  const next = createStage(art);
  root.querySelectorAll(".routine-art").forEach((frame) => {
    if (!next.has(frame.dataset.step)) return;
    const canvas = make("canvas", "routine-canvas");
    frame.append(canvas);
    next.add(frame.dataset.step, canvas, () => frame.classList.add("has-3d"));
  });
  stage = next;
  onPage().forEach((r) => r.steps.forEach((s) => stage.setDone(s.id, s.done)));
}

async function onResize(root) {
  const wasOpen = open;
  open = root.clientWidth > 0; // zero while the page is hidden
  if (!open) {
    if (stage) stage.stop();
    if (chosen) choose(root, null);
    return;
  }
  try {
    await (loading = loading || load3d(root));
  } catch (err) {
    loading = null; // allow retry on next open after a transient fetch error
    console.warn("3D pictures unavailable, showing emoji", err);
    return;
  }
  if (!stage || !open) return;
  stage.resize();
  if (!wasOpen) stage.playAll();
}

function tap(root, step) {
  if (Date.now() - (step.tappedAt || 0) < DOUBLE_TAP_MS || isLocked(step)) return;
  toggle(root, step);
}

/** Holding a locked card asks before undoing it. Letting go or sliding off early does nothing. */
function watchHold(root, step, card) {
  let timer = null;
  const cancel = () => { clearTimeout(timer); timer = null; };
  card.addEventListener("pointerdown", () => {
    cancel();
    if (isLocked(step)) timer = setTimeout(() => askUndo(root, step), HOLD_MS);
  });
  ["pointerup", "pointerleave", "pointercancel"].forEach((name) => card.addEventListener(name, cancel));
  card.addEventListener("contextmenu", (e) => e.preventDefault()); // a long press must not open a menu
}

function askUndo(root, step) {
  if (!isLocked(step)) return;
  if (shown.needs_pin) return askPin(root, step);
  const note = root.children[root.children.length - 1];
  const ask = make("div", "routine-ask", `Undo “${step.label}”?`);
  const close = () => { if (note.children[0] === ask) note.replaceChildren(); };
  const undo = make("button", "routine-undo", "Undo");
  const keep = make("button", "routine-keep", "Keep");
  undo.addEventListener("click", () => {
    close();
    if (step.done) toggle(root, step);
  });
  keep.addEventListener("click", close);
  ask.append(undo, keep);
  note.textContent = "";
  note.append(ask);
  setTimeout(close, ASK_MS);
}

function save(step, body) {
  return fetch(`/api/routine/${step.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

/** Keypad for the parent PIN, laid out like the iPad's passcode screen. The step only changes once the hub has accepted the PIN. */
function askPin(root, step) {
  const note = root.children[root.children.length - 1];
  const pad = make("div", "routine-pin");
  pad.setAttribute("role", "dialog");
  pad.setAttribute("aria-modal", "true");
  pad.setAttribute("aria-label", "Parent PIN");
  pad.addEventListener("touchstart", () => {}, { passive: true }); // Safari only shows a key as pressed when something listens for touches
  const message = make("div", "routine-pin-message", `Undo “${step.label}”`);
  message.setAttribute("role", "status");
  const dots = make("div", "routine-pin-dots");
  dots.append(...[0, 1, 2, 3].map(() => make("span", "")));
  dots.setAttribute("aria-hidden", "true");
  const keys = make("div", "routine-pin-keys"), corner = make("button", "routine-pin-corner", "Cancel"); // turns into Delete while there are digits
  let pin = "", busy = false, timer = null;
  const close = () => { clearTimeout(timer); pin = ""; if (note.children[0] === pad) note.replaceChildren(); };
  const stayOpen = () => { clearTimeout(timer); timer = setTimeout(close, PIN_MS); };
  const show = () => {
    [...dots.children].forEach((dot, i) => { dot.className = i < pin.length ? "is-on" : ""; });
    corner.textContent = pin ? "Delete" : "Cancel";
  };
  const shake = () => { // once, as the iPad does for a wrong passcode
    if (!dots.animate || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    dots.animate([0, -18, 18, -18, 18, -6, 0].map((x) => ({ transform: `translateX(${x}px)` })), { duration: 400, easing: "ease-in-out" });
  };

  async function press(key) {
    if (busy) return;
    stayOpen();
    pin = key === "Delete" ? pin.slice(0, -1) : pin + key;
    show();
    if (pin.length < 4) return;
    busy = true;
    let wrong = false;
    try {
      const res = await save(step, { done: false, pin });
      if (res.ok) {
        step.done = false;
        step.lockedUntil = 0;
        paint(root);
        close();
      } else {
        wrong = res.status === 403;
        message.textContent = res.status === 429 ? "Too many tries. Wait 5 minutes." : res.status === 403 ? "Wrong PIN. Try again." : "Couldn't undo it. Try again.";
      }
    } catch {
      message.textContent = "Couldn't reach the hub. Try again.";
    }
    pin = "";
    busy = false;
    show();
    if (wrong) shake();
  }

  keys.append(...["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"].map((key) => {
    const button = make("button", "routine-pin-key", key);
    button.dataset.letters = KEY_LETTERS[key] || "";
    button.setAttribute("aria-label", key); // without the letters
    button.addEventListener("click", () => press(key));
    return button;
  }), corner);
  corner.addEventListener("click", () => (pin ? press("Delete") : close()));
  pad.append(make("div", "routine-pin-title", "Enter Parent PIN"), message, dots, keys);
  note.textContent = "";
  note.append(pad);
  stayOpen();
}

async function toggle(root, step) {
  const now = Date.now(), lockedBefore = step.lockedUntil;
  step.tappedAt = now;
  step.done = !step.done; // show it at once; put back below if the hub does not save it
  step.lockedUntil = step.done ? now + shown.lock_s * 1000 : 0;
  paint(root);
  if (stage && step.done) stage.play(step.id, { celebrate: true });
  const note = root.children[root.children.length - 1];
  try {
    const res = await save(step, { done: step.done });
    if (!res.ok) throw new Error("not saved");
    note.textContent = "";
  } catch {
    step.done = !step.done;
    step.lockedUntil = lockedBefore;
    paint(root);
    note.textContent = "Couldn't reach the hub. Try again.";
  }
}

/** Open a routine by hand, or go back to the one for the time of day with null. */
function choose(root, id) {
  chosen = id;
  const next = chosen || shown.show || null;
  if (next === view) return;
  view = next;
  build(root);
  paint(root);
}

function build(root) {
  builds++;
  const panels = onPage().map((routine) => {
    const panel = make("section");
    const head = make("div", "routine-head");
    const flower = make("span", "routine-flower");
    flower.setAttribute("role", "img");
    head.append(make("h2", "routine-title", routine.title), make("span", "routine-cheer"));
    shown.routines.filter((r) => view && r !== routine).forEach((other) => {
      const swap = make("button", "routine-swap", other.title);
      swap.setAttribute("aria-label", `Show ${other.title}`);
      swap.addEventListener("click", () => choose(root, other.id));
      head.append(swap);
    });
    head.append(flower);
    const cards = make("div", "routine-cards");
    cards.append(...routine.steps.map((step) => {
      const card = make("button");
      const art = make("span", "routine-art");
      art.dataset.step = step.id;
      art.setAttribute("aria-hidden", "true"); // the label already says it
      art.append(make("span", "routine-emoji", step.emoji));
      card.append(art, make("span", "routine-label", step.label), make("span", "routine-check", "✓"));
      card.addEventListener("click", () => tap(root, step));
      watchHold(root, step, card);
      return card;
    }));
    panel.append(head, cards);
    return panel;
  });
  if (stage) stage.close();
  stage = loading = null;
  root.replaceChildren(...panels, make("div", "routine-note"));
  if (open) {
    open = false;
    onResize(root);
  } else if (globalThis.ResizeObserver && !root.dataset.watched) { // also reports the page being shown and hidden
    root.dataset.watched = "1";
    new ResizeObserver(() => onResize(root)).observe(root);
  }
}

/** Fetch the chart again when Morning gives way to Bedtime or a new day starts; keep trying if the hub is away. */
function watchSwitch(root, seconds) {
  clearTimeout(switchTimer);
  switchTimer = setTimeout(async () => {
    chosen = null;
    try {
      const res = await fetch("/api/routine");
      if (!res.ok) throw new Error("not loaded");
      renderRoutine(root, await res.json());
    } catch {
      watchSwitch(root, 60);
    }
  }, seconds * 1000);
}

/** Shows one routine, normally the one the hub says fits the time of day, so only its pictures have to be built. */
function renderRoutine(root, data) {
  if (!root || !data || !data.routines) return;
  if (data.show) watchSwitch(root, data.switch_s);
  const next = chosen || data.show || null;
  const layout = (d) => JSON.stringify(d.routines.map((r) => [r.id, r.title, r.steps.map((s) => [s.id, s.label, s.emoji])]));
  if (!shown || layout(shown) !== layout(data)) {
    shown = data;
    view = next;
    build(root);
  } else {
    // Keep the same cards, so an update never replaces one mid-tap
    shown.routines.forEach((r, i) => r.steps.forEach((s, j) => { s.done = data.routines[i].steps[j].done; }));
  }
  shown.show = data.show;
  shown.lock_s = data.lock_s;
  shown.needs_pin = data.needs_pin;
  shown.routines.forEach((r, i) => r.steps.forEach((s, j) => {
    s.lockedUntil = Date.now() + data.routines[i].steps[j].locked_s * 1000;
  }));
  if (view !== next) {
    view = next;
    build(root);
  }
  paint(root);
}

export { renderRoutine };
