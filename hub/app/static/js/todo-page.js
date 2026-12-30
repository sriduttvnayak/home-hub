import { renderTodos, applyThemes } from "./todo.js";

const status = document.getElementById("todo-status");
const board = document.getElementById("todo-board");

async function load() {
  try {
    const res = await fetch("/api/todos", { cache: "no-store" });
    if (!res.ok) throw new Error("fetch failed");
    renderTodos(board, await res.json());
    status.textContent = "";
  } catch {
    status.textContent = "Can't reach the hub. Are you on the home Wi-Fi?";
  }
}

load();
setInterval(() => applyThemes(board), 60000);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) load();
});
