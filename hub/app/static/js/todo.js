/* Family to-do quadrant. Standalone (no core.js) so the phone page /todo can load it without the dashboard. */

import { themeForHour } from "./themes.js";

function make(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text != null) el.textContent = text; // textContent keeps typed text from being read as HTML
  return el;
}

async function send(root, square, method, path, body) {
  const note = square.querySelector(".todo-note");
  try {
    const res = await fetch(`/api/todos${path}`, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json();
    if (data.todos) renderTodos(root, data.todos);
    note.textContent = res.ok ? "" : data.message || "Couldn't save";
    return res.ok;
  } catch {
    note.textContent = "Couldn't reach the hub — not saved";
    return false;
  }
}

/* Optional private titles; read once per page load, and the built-in ones stay if there are none */
let privateNames = null;
function loadPrivateNames(root) {
  if (privateNames) return;
  privateNames = {};
  fetch("/config-logos/princess-names.json")
    .then((res) => (res.ok ? res.json() : {}))
    .then((names) => {
      privateNames = names;
      for (const square of root.children) delete square.dataset.theme;
      applyThemes(root);
    })
    .catch(() => {});
}

/* Call at any time: it only touches the page when the hour's theme differs from the one showing */
function applyThemes(root) {
  if (!root) return;
  for (const square of root.children) {
    if (!square.dataset.princess) continue;
    loadPrivateNames(root);
    const theme = themeForHour();
    if (square.dataset.theme === theme.id) continue;
    square.dataset.theme = theme.id;
    square.style.setProperty("--owner", theme.color);
    square.style.setProperty("--theme-from", theme.from);
    square.style.setProperty("--theme-to", theme.to);
    square.querySelector(".todo-theme").textContent = privateNames[theme.id] || theme.title;
    const art = square.querySelector(".todo-art");
    art.innerHTML = theme.art;
    const own = make("img");
    own.alt = "";
    own.onload = () => square.dataset.theme === theme.id && art.replaceChildren(own);
    own.src = `/config-logos/princess-${theme.id}.png`; // optional private picture; the drawing stays if missing
  }
}

function buildSquare(root, owner) {
  const square = make("section", "todo-square");
  if (owner.princess) square.dataset.princess = "1";
  square.style.setProperty("--owner", owner.color);
  const head = make("div", "todo-head");
  head.append(make("span", "todo-owner", owner.name), make("span", "todo-theme"), make("span", "todo-count"));
  const form = make("form", "todo-form");
  const input = make("input", "todo-input");
  input.placeholder = "Add a to-do";
  input.maxLength = 140;
  input.enterKeyHint = "done";
  input.autocomplete = "off";
  input.setAttribute("aria-label", `Add a to-do for ${owner.name}`);
  const add = make("button", "todo-add", "+");
  add.setAttribute("aria-label", `Save to-do for ${owner.name}`);
  form.append(input, add);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const title = input.value.trim();
    if (!title || add.disabled) return;
    add.disabled = true; // a double tap must not add it twice
    if (await send(root, square, "POST", "", { owner: owner.name, title })) input.value = "";
    add.disabled = false;
  });
  square.append(make("div", "todo-art"), head, make("div", "todo-list"), make("div", "todo-note"), form);
  return square;
}

function buildItem(root, square, item) {
  const row = make("div", `todo-item ${item.done ? "is-done" : ""}`);
  const toggle = make("button", "todo-toggle");
  toggle.setAttribute("role", "checkbox");
  toggle.setAttribute("aria-checked", String(item.done));
  toggle.append(make("span", "todo-box", item.done ? "✓" : ""), make("span", "todo-title", item.title));
  toggle.addEventListener("click", () => send(root, square, "PATCH", `/${item.id}`, { done: !item.done }));
  row.append(toggle);
  if (item.done) {
    const del = make("button", "todo-delete", "×");
    del.setAttribute("aria-label", `Delete ${item.title}`);
    del.addEventListener("click", () => send(root, square, "DELETE", `/${item.id}`));
    row.append(del);
  }
  return row;
}

function renderTodos(root, data) {
  if (!root || !data || !data.owners) return;
  // Squares are rebuilt only if the people change, so an update never wipes what someone is typing
  const key = JSON.stringify(data.owners.map((o) => [o.name, o.color, o.princess]));
  if (root.dataset.owners !== key) {
    root.dataset.owners = key;
    root.replaceChildren(...data.owners.map((o) => buildSquare(root, o)));
  }
  applyThemes(root);
  data.owners.forEach((owner, i) => {
    const square = root.children[i];
    const open = owner.items.filter((t) => !t.done).length;
    square.querySelector(".todo-count").textContent = open || "";
    const list = square.querySelector(".todo-list");
    list.replaceChildren(
      ...(owner.items.length ? owner.items.map((t) => buildItem(root, square, t)) : [make("div", "todo-empty", "All clear")])
    );
  });
}

export { renderTodos, applyThemes };
