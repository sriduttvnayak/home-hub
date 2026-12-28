/* Picture routine chart for a young child: tap a card when it is done, tap again to undo. */

const DOUBLE_TAP_MS = 700; // small fingers often tap twice; the second tap must not undo the first
let shown = null;

function make(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text != null) el.textContent = text;
  return el;
}

function paint(root) {
  shown.routines.forEach((routine, r) => {
    const panel = root.children[r];
    const done = routine.steps.filter((s) => s.done).length;
    const all = done === routine.steps.length;
    panel.className = `routine-panel routine-${routine.id} ${all ? "is-complete" : ""}`;
    panel.querySelector(".routine-stars").textContent = all ? "All done! 🎉" : "★".repeat(done) + "☆".repeat(routine.steps.length - done);
    routine.steps.forEach((step, i) => {
      const card = panel.querySelector(".routine-cards").children[i];
      card.className = `routine-card ${step.done ? "is-done" : ""}`;
      card.setAttribute("aria-pressed", String(step.done));
    });
  });
}

async function toggle(root, step) {
  const now = Date.now();
  if (now - (step.tappedAt || 0) < DOUBLE_TAP_MS) return;
  step.tappedAt = now;
  step.done = !step.done; // show it at once; put back below if the hub does not save it
  paint(root);
  const note = root.children[root.children.length - 1];
  try {
    const res = await fetch(`/api/routine/${step.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ done: step.done }),
    });
    if (!res.ok) throw new Error("not saved");
    note.textContent = "";
  } catch {
    step.done = !step.done;
    paint(root);
    note.textContent = "Couldn't reach the hub. Try again.";
  }
}

function build(root) {
  const panels = shown.routines.map((routine) => {
    const panel = make("section");
    const head = make("div", "routine-head");
    head.append(make("h2", "routine-title", routine.title), make("span", "routine-stars"));
    const cards = make("div", "routine-cards");
    cards.append(...routine.steps.map((step) => {
      const card = make("button");
      const art = make("span", "routine-art");
      art.setAttribute("aria-hidden", "true"); // the label already says it
      art.append(make("span", "routine-emoji", step.emoji));
      card.append(art, make("span", "routine-label", step.label), make("span", "routine-star", "⭐️"));
      card.addEventListener("click", () => toggle(root, step));
      return card;
    }));
    panel.append(head, cards);
    return panel;
  });
  root.replaceChildren(...panels, make("div", "routine-note"));
}

function renderRoutine(root, data) {
  if (!root || !data || !data.routines) return;
  const layout = (d) => JSON.stringify(d.routines.map((r) => [r.id, r.title, r.steps.map((s) => [s.id, s.label, s.emoji])]));
  if (!shown || layout(shown) !== layout(data)) {
    shown = data;
    build(root);
  } else {
    // Keep the same cards, so an update never replaces one mid-tap
    shown.routines.forEach((r, i) => r.steps.forEach((s, j) => { s.done = data.routines[i].steps[j].done; }));
  }
  paint(root);
}

export { renderRoutine };
