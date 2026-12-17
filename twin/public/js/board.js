// The board: a real table on wide screens, cards on phones (both are built from the same list). Rows are kept and moved, not rebuilt,
// so a refresh never takes the keyboard focus away.
import { h, $ } from "./dom.js";
import { chip, kindOf } from "./chip.js";
import { state, emit, pendingAsLead } from "./state.js";
import { getLeads } from "./api.js";
import { when, nextResetIso, zoneId, zoneShort, sameEmail } from "./fmt.js";

const caches = { rows: new Map(), cards: new Map() };
let timer = 0;

const listForBoard = () => {
  const p = state.pending;
  if (!p) return state.leads;
  // the visitor's own lead with this email is shown by the pending row until the answer arrives
  return [pendingAsLead(p), ...state.leads.filter((l) => l.seeded || !sameEmail(l.email, p.email))];
};
const sig = (l) => JSON.stringify([l.id, l.name, l.company, l.label, l.status, l.score, l.reason, l.owner, l.source, l.updated_at, l.seeded, state.dups.has(l.id)]);
const text = (v, fallback = "-") => (v == null || v === "" ? fallback : String(v));

function nameCell(l) {
  return [
    h("button", { type: "button", class: "row-open", "aria-haspopup": "dialog" }, h("span", { class: "clamp clamp-2", text: text(l.name, "Unnamed lead") })),
    l.company ? h("div", { class: "sub clamp clamp-2", text: l.company }) : null,
    h("div", { class: "sub when-inline", text: when2(l) }),
    !l.seeded ? h("span", { class: "tag", text: l.pending ? "Your lead, sending" : "Your lead" }) : null,
  ];
}
function when2(l) { return l.pending ? "Now" : when(l.updated_at); }
const dupNote = (l) => (state.dups.has(l.id) ? h("span", { class: "sub", text: state.labels.duplicate ?? "Updated existing lead" }) : null);

function buildRow(l) {
  return h("tr", { "data-testid": "lead-row", "data-id": l.id, "data-kind": kindOf(l), class: l.seeded ? "" : "is-own" },
    h("td", { class: "c-score" }, chip(l), dupNote(l)),
    h("td", { class: "c-lead" }, ...nameCell(l)),
    h("td", { class: "c-reason" }, h("span", { class: "clamp", text: text(l.reason) })),
    h("td", { class: "c-owner" }, l.owner ? h("span", { class: "owner" }, h("span", { class: "initial", "aria-hidden": "true", text: String(l.owner)[0] }), String(l.owner)) : "-"),
    h("td", { class: "c-source", text: text(l.source) }),
    h("td", { class: "c-updated", text: when2(l) }));
}
function buildCard(l) {
  return h("li", { "data-testid": "lead-card", "data-id": l.id, class: `lead-card${l.seeded ? "" : " is-own"}` },
    h("div", { class: "card-top" }, chip(l), h("button", { type: "button", class: "row-open", "aria-haspopup": "dialog" }, h("span", { class: "clamp clamp-2", text: text(l.name, "Unnamed lead") }))),
    l.company ? h("div", { class: "sub clamp clamp-2", text: l.company }) : null,
    !l.seeded ? h("div", { class: "sub" }, h("span", { class: "tag", text: l.pending ? "Your lead, sending" : "Your lead" })) : null,
    dupNote(l) ? h("div", { class: "sub" }, dupNote(l)) : null,
    h("p", { class: "clamp", text: text(l.reason) }),
    h("p", { class: "card-meta" }, h("span", { text: `Owner: ${text(l.owner)}` }), h("span", { text: `Source: ${text(l.source)}` }), h("span", { text: when2(l) })));
}

function sync(container, list, cache, build) {
  const seen = new Set();
  const els = list.map((l) => {
    let hit = cache.get(l.id);
    const s = sig(l);
    if (!hit || hit.sig !== s) { hit = { sig: s, el: build(l) }; cache.set(l.id, hit); }
    seen.add(l.id);
    return hit.el;
  });
  for (const id of [...cache.keys()]) if (!seen.has(id)) cache.delete(id);
  els.forEach((el, i) => { if (container.children[i] !== el) container.insertBefore(el, container.children[i] ?? null); });
  while (container.children.length > els.length) container.lastElementChild.remove();
}

function renderBudget() {
  const b = state.budget, el = $("budget-meter");
  if (!b) { el.replaceChildren(h("p", { class: "budget-line", text: "AI budget today: checking" })); return; }
  const left = Math.max(0, Number(b.leads_left) || 0);
  const used = Number(b.used) || 0, cap = Number(b.cap) || 0;
  const total = Math.max(left, used > 0 && cap > used ? Math.round((left * cap) / (cap - used)) : left);
  const reset = when(b.resets_at || nextResetIso());
  const line = left > 0 ? `AI budget today: ${left} of about ${total} leads left` : "AI budget today: used up";
  const sub = left > 0
    ? `Shared by all visitors. It resets at ${reset}.`
    : `Shared by all visitors. A recorded run plays instead of a live score. It resets at ${reset}.`;
  const fill = h("div", { class: "meter-fill" });
  fill.style.setProperty("--fill", String(total > 0 ? Math.round((left / total) * 100) : 0));
  el.replaceChildren(h("p", { class: "budget-line", text: line }), h("div", { class: "meter-bar", "aria-hidden": "true" }, fill), h("p", { class: "budget-sub", text: sub }));
}

const TALLY = [["hot", "Hot"], ["warm", "Warm"], ["cold", "Cold"]];
function renderTally(list) {
  const el = $("board-tally");
  const n = { hot: 0, warm: 0, cold: 0 };
  for (const l of list) { const k = kindOf(l); if (k in n) n[k]++; }
  el.hidden = !state.loaded;
  el.replaceChildren(...TALLY.map(([k, w]) => h("b", { class: `t-${k}` }, h("span", { text: String(n[k]) }), state.labels[k] ?? w)));
}

export function renderBoard() {
  const list = listForBoard();
  sync($("board-rows"), list, caches.rows, buildRow);
  sync($("board-cards"), list, caches.cards, buildCard);
  $("skeleton").hidden = state.loaded || state.loadError;
  $("board").setAttribute("aria-busy", String(state.loading));
  $("error-banner").hidden = !state.loadError;
  $("offline-banner").hidden = !state.offline;
  const own = state.leads.filter((l) => !l.seeded).length + (state.pending ? 1 : 0);
  renderTally(list);
  $("board-count").textContent = state.loaded ? `${list.length} leads${own ? `, ${own} yours` : ""}` : "";
  $("board-foot").textContent = state.updatedAt
    ? `Board updated ${when(state.updatedAt)}. All times are in your time zone, ${zoneId}${zoneShort() && zoneShort() !== zoneId ? ` (${zoneShort()})` : ""}; they are stored in UTC.`
    : "";
  renderBudget();
}

export async function refreshBoard({ quiet = false } = {}) {
  if (!quiet) { state.loading = true; state.loadError = false; renderBoard(); }
  try {
    const r = await getLeads();
    if (!r.ok || !Array.isArray(r.json.leads)) throw new Error("bad answer");
    const leads = r.json.leads.slice();
    for (const mine of state.mine.values()) if (!leads.some((l) => l.id === mine.id)) leads.unshift(mine);
    state.leads = leads;
    if (r.json.budget) state.budget = r.json.budget;
    state.loaded = true; state.loadError = false; state.updatedAt = new Date().toISOString();
  } catch {
    if (!quiet || !state.loaded) state.loadError = true;
  } finally {
    state.loading = false;
    renderBoard();
  }
}

/** Refresh every 2 seconds, only while the visitor's own lead is being processed. */
export const startPolling = () => { stopPolling(); timer = window.setInterval(() => refreshBoard({ quiet: true }), 2000); };
export function stopPolling() { clearInterval(timer); timer = 0; }

export function initBoard(onOpen) {
  state.offline = !navigator.onLine;
  for (const c of [$("board-rows"), $("board-cards")]) {
    c.addEventListener("click", (e) => { const row = e.target.closest("[data-id]"); if (row) onOpen(row.dataset.id); });
  }
  $("board-retry").addEventListener("click", () => refreshBoard());
  window.addEventListener("offline", () => { state.offline = true; renderBoard(); });
  window.addEventListener("online", () => { state.offline = false; renderBoard(); refreshBoard(); });
}
export { kindOf };
