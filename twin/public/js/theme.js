// System / Light / Dark. The boot script has already set the first values; this handles the switch.
import { $ } from "./dom.js";
const ORDER = ["system", "light", "dark"];
const WORD = { system: "System", light: "Light", dark: "Dark" };
const KEY = "tallpine-theme";
const mq = window.matchMedia("(prefers-color-scheme: dark)");

function apply(choice) {
  const root = document.documentElement;
  root.dataset.themeChoice = choice;
  root.dataset.theme = choice === "system" ? (mq.matches ? "dark" : "light") : choice;
  const next = ORDER[(ORDER.indexOf(choice) + 1) % ORDER.length];
  $("theme-label").textContent = WORD[choice];
  $("theme-toggle").title = `Switch to ${WORD[next]}`;
}
export function initTheme(toast) {
  let choice = document.documentElement.dataset.themeChoice || "system";
  apply(choice);
  $("theme-toggle").addEventListener("click", () => {
    choice = ORDER[(ORDER.indexOf(choice) + 1) % ORDER.length];
    try { localStorage.setItem(KEY, choice); } catch { /* storage blocked: the choice lasts for this visit */ }
    apply(choice);
    toast(`Theme set to ${WORD[choice]}.`, 2500);
  });
  mq.addEventListener("change", () => { if (choice === "system") apply(choice); });
}
