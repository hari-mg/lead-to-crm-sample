// Runs in <head> before the page paints, so the chosen theme is there from the first frame (no flash).
// "System" follows the device; the choice is kept in localStorage under tallpine-theme.
(function () {
  var choice = "system";
  try { choice = localStorage.getItem("tallpine-theme") || "system"; } catch (e) { /* storage blocked: System */ }
  if (choice !== "light" && choice !== "dark") choice = "system";
  var dark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
  var root = document.documentElement;
  root.dataset.themeChoice = choice;
  root.dataset.theme = choice === "system" ? (dark ? "dark" : "light") : choice;
})();
