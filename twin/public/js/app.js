// Page boot. Order matters a little: the board is fetched first because that call gives this visitor their anonymous session cookie.
import { $, h } from "./dom.js";
import { icon } from "./icons.js";
import { state } from "./state.js";
import { getConfig } from "./api.js";
import { initTheme } from "./theme.js";
import { initLinks } from "./links.js";
import { toast } from "./toast.js";
import { createTurnstile } from "./turnstile.js";
import { initBoard, renderBoard, refreshBoard, startPolling, stopPolling } from "./board.js";
import { initPanels, openLead, openHow, openRecorded, swapPending } from "./panel.js";
import { initForm } from "./form.js";
import { zoneId, zoneShort } from "./fmt.js";

const json = (path, fallback) => fetch(path).then((r) => (r.ok ? r.json() : fallback)).catch(() => fallback);
const HINT_KEY = "tallpine-hint-closed";

function initHint() {
  const hint = $("first-visit-hint");
  let closed = false;
  try { closed = localStorage.getItem(HINT_KEY) === "1"; } catch { /* storage blocked: show it */ }
  if (closed) { hint.remove(); return; }
  $("hint-close").addEventListener("click", () => {
    try { localStorage.setItem(HINT_KEY, "1"); } catch { /* the hint comes back next visit */ }
    hint.remove();
    $("form-heading").focus();
  });
}

function renderNotInDemo() {
  $("not-in-demo").replaceChildren(...Object.values(state.notInDemo).map((line) =>
    h("li", { "data-testid": "not-in-demo" }, icon("info"), h("span", { text: line }))));
}

async function boot() {
  // Everything below that touches the page is synchronous, so the board request leaves in the first moments of the load.
  initTheme(toast);
  initLinks(toast);
  initHint();
  const short = zoneShort();
  $("zone-note").textContent = `Times are shown in your time zone, ${zoneId}${short && short !== zoneId ? ` (${short})` : ""}. They are stored in UTC.`;
  initBoard(openLead);
  const boardLoaded = refreshBoard();

  const [labels, notInDemo] = await Promise.all([json("/labels.json", {}), json("/not-in-demo.json", {})]);
  state.labels = labels; state.notInDemo = notInDemo;
  renderNotInDemo();

  const turnstile = createTurnstile();
  const panels = { openLead, openHow, openRecorded, swapPending };
  initPanels(labels);
  $("open-how").addEventListener("click", (e) => { e.preventDefault(); openHow(); });
  const board = { render: renderBoard, refresh: refreshBoard, startPolling, stopPolling };
  initForm({ turnstile, board, panels });
  renderBoard();

  await boardLoaded; // the board call gives this visitor their anonymous session cookie; the config call comes after it
  state.ready = (async () => {
    try { const r = await getConfig(); if (r.ok) state.config = r.json; } catch { /* the form shows its own message on send */ }
    state.config ??= {};
    await turnstile.init(state.config);
    showModelNote(state.config.demo_model);
    const limit = state.config.visitor_daily_limit;
    $("limit-note").textContent = limit ? `Each visitor can send up to ${limit} leads a day.` : "";
  })();
  await state.ready;
  if (location.hash === "#how-it-works") openHow();
}
/** Says which model the demo runs, and which model the case study's scores are for (Hari, 2026-12-17). Nothing shows when the config names no model. */
function showModelNote(m) {
  const note = $("model-note");
  if (!m?.name) { note.hidden = true; return; }
  note.textContent = m.free
    ? `This demo runs ${m.name}, a free model on ${m.host}. The scores in the case study are for Claude Sonnet 5.5, with this model's scores beside them.`
    : `This demo runs ${m.name}${m.host ? ` on ${m.host}` : ""}.`;
  note.hidden = false;
}
boot();
