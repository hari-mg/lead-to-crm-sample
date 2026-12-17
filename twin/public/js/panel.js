// The two side panels. A lead opens at once with its nine steps listed, then fills in when the step history arrives.
import { h, $ } from "./dom.js";
import { chip } from "./chip.js";
import { icon } from "./icons.js";
import { state, pendingAsLead } from "./state.js";
import { getLead } from "./api.js";
import { when, usd, zoneId } from "./fmt.js";

export const STEP_NAMES = ["Received", "Checked", "Scored", "Spam check", "Duplicate check", "Saved to CRM", "Added to sheet", "Team alerted", "Lead emailed"];
const WORD = { done: "Done", skipped: "Skipped", failed: "Failed", loading: "Loading", waiting: "Waiting", none: "No record" };
const ICON = { done: "check", skipped: "minus", failed: "cross", loading: "dot", waiting: "dot", none: "minus" };

let seq = 0;          // guards against an older answer landing after a newer panel opened
let returnTo = null;  // what had focus before the panel opened
let openFor = null;   // the lead id the panel shows

const lead$ = () => $("lead-panel");
const text = (v, fallback = "Not stated") => (v == null || v === "" ? fallback : String(v));

function closeButton(dialog) {
  return h("button", { type: "button", class: "btn btn-ghost icon-btn", "aria-label": "Close this panel", onclick: () => dialog.close() }, icon("cross"));
}
function show(dialog) {
  if (!dialog.open) { const a = document.activeElement; returnTo = a && a !== document.body ? a : null; dialog.showModal(); }
}
function restoreFocus() {
  const id = openFor; openFor = null;
  let target = returnTo?.isConnected ? returnTo : null;
  if (!target && id) target = [...document.querySelectorAll(`[data-id="${CSS.escape(id)}"] .row-open`)].find((b) => b.offsetParent !== null) ?? null;
  (target ?? $("board-heading") ?? document.body).focus?.({ preventScroll: true });
  returnTo = null;
}

// ---- pieces of the lead panel ----
const kv = (rows) => h("dl", { class: "kv" }, rows.flatMap(([k, v, cls]) => [h("dt", { text: k }), h("dd", { class: cls ?? "", text: v })]));
const section = (title, ...kids) => h("section", { class: "p-section" }, h("h3", { text: title }), ...kids);

function stepList(steps, phase) {
  const byName = new Map((steps ?? []).map((s) => [s.step, s]));
  return h("ol", { class: "steps" }, STEP_NAMES.map((name) => {
    const s = byName.get(name);
    const st = s?.status ?? (phase === "loading" ? "loading" : phase === "waiting" ? "waiting" : "none");
    return h("li", { "data-step": name, class: `st-${st}` },
      h("span", { class: "step-icon" }, icon(ICON[st] ?? "dot")),
      h("div", { class: "step-main" },
        h("span", { class: "step-name" }, name, h("span", { class: "step-state", text: WORD[st] ?? st })),
        s?.detail ? h("p", { class: "step-detail", text: s.detail }) : null,
        s?.at ? h("p", { class: "step-time", text: when(s.at) }) : null));
  }));
}
const statusOf = (steps, name) => (steps ?? []).find((s) => s.step === name);
const nid = (key) => h("p", { class: "nid", "data-testid": "panel-not-in-demo", text: state.notInDemo[key] ?? "" });
const mock = (title, key, ...body) => h("section", { class: "mock" },
  h("div", { class: "mock-head" }, h("h3", { text: title }), h("span", { class: "mock-badge", text: "Shown here, not a real tool" })),
  h("div", { class: "mock-body" }, ...body), nid(key));

function mocks(lead, steps) {
  const f = lead.fields ?? {};
  const crm = statusOf(steps, "Saved to CRM"), sheet = statusOf(steps, "Added to sheet"), alert = statusOf(steps, "Team alerted"), mail = statusOf(steps, "Lead emailed");
  const first = String(lead.name ?? "there").trim().split(/\s+/)[0] || "there";
  const company = lead.company || f.company || "";
  return h("div", { class: "p-section" },
    mock("CRM record (a table in this demo)", "hubspot", crm && crm.status !== "done"
      ? h("p", { text: crm.detail || "Not saved to the CRM." })
      : h("table", { class: "mock-table" }, h("tbody", {}, ...[
        ["Contact", lead.name], ["Company", company], ["AI lead score", lead.label], ["AI lead reason", lead.reason], ["AI suggested owner", lead.owner], ["Lead source", lead.source],
      ].map(([k, v]) => h("tr", {}, h("th", { scope: "row", text: k }), h("td", { text: text(v, "-") })))))),
    mock("Sheet row (a table in this demo)", "sheet", h("table", { class: "mock-table" }, h("tbody", {}, ...[
      ["Time", sheet?.at ? when(sheet.at) : "-"], ["Name", lead.name], ["Score", lead.label], ["Owner", lead.owner],
      ["Saved to CRM", crm?.status ?? "-"], ["Team alerted", alert?.status ?? "-"], ["Lead emailed", mail?.status ?? "-"],
    ].map(([k, v]) => h("tr", {}, h("th", { scope: "row", text: k }), h("td", { text: text(v, "-") })))))),
    mock("Slack alert (a card in this demo)", "slack", alert?.status === "done"
      ? h("div", { class: "slack" }, h("div", { class: "slack-avatar", "aria-hidden": "true", text: "T" }),
        h("div", {}, h("p", { class: "slack-who" }, "Tallpine alerts", h("span", { text: `#leads, ${alert.at ? when(alert.at) : "now"}` })),
          h("div", { class: "slack-card" },
            h("strong", { text: `${lead.label}: ${lead.name}${company ? `, ${company}` : ""}` }),
            h("span", { text: `Suggested owner: ${text(lead.owner, "to be decided")}` }),
            h("span", { text: lead.reason ?? "" }))))
      : h("p", { text: alert?.detail || "No alert for this lead. Only Hot leads, and leads that need review, get one." })),
    mock("Confirmation email (a card in this demo)", "email", mail?.status === "done"
      ? h("div", { class: "mail-body" },
        h("div", { class: "mail-head" }, h("span", {}, h("b", { text: "To" }), lead.email ?? ""), h("span", {}, h("b", { text: "Subject" }), "Thanks for getting in touch with Tallpine Studio (fictional)")),
        h("p", { text: `Hi ${first}, thanks for your message. We have it, and ${text(lead.owner, "a member of the team")} will reply soon.` }),
        h("p", { class: "help", text: "A sample email: nothing is sent from this demo." }))
      : h("p", { text: mail?.detail || "No email for this lead." })));
}

function fieldsList(lead) {
  const f = lead.fields ?? {};
  return kv([
    ["Company", text(lead.company || f.company)], ["Role", text(f.role)], ["Country", text(f.country)],
    ["Budget", usd(f.budget_usd) ?? "Not stated"], ["Timeline", text(f.timeline)], ["Need", text(f.need)],
    ["Email", text(lead.email)], ["Source", text(lead.source)], ["Message", text(lead.message), "long"],
  ]);
}

function renderLead(lead, { steps, phase, onRetry, recorded }) {
  const d = lead$();
  const meta = h("div", { class: "p-meta" }, chip(lead),
    h("span", { text: `Owner: ${text(lead.owner, "to be decided")}` }),
    lead.updated_at ? h("span", { text: `Updated ${when(lead.updated_at)}` }) : null,
    !lead.seeded && !recorded ? h("span", { class: "tag", text: "Your lead" }) : null,
    state.dups.has(lead.id) ? h("span", { class: "tag", text: state.labels.duplicate ?? "Updated existing lead" }) : null);
  const body = h("div", { class: "drawer-body", tabindex: "0", role: "region", "aria-label": "Lead details, scrollable" },
    meta,
    recorded ? h("p", { class: "p-note", text: `${recorded}. It is a made-up lead, and the steps below were recorded earlier.` }) : null,
    lead.pending ? h("p", { class: "p-note", text: "Scoring is in progress. The steps fill in when the AI has answered." }) : null,
    section("Reason", h("p", { class: "p-reason", text: text(lead.reason, "No reason recorded.") })),
    section("Fields", fieldsList(lead)),
    section("The trail this lead took", phase === "error"
      ? h("div", { class: "notice notice-warn" }, icon("alert"), h("div", { class: "notice-body" },
        h("p", { text: "We could not load the step history for this lead." }),
        onRetry ? h("div", { class: "notice-actions" }, h("button", { type: "button", class: "btn btn-secondary", onclick: onRetry }, "Try again")) : null))
      : null, stepList(steps, phase)),
    phase === "ok" ? section("Where the lead goes", mocks(lead, steps)) : null,
    h("p", { class: "help", text: `Times are shown in your time zone, ${zoneId}.` }));
  d.replaceChildren(h("div", { class: "drawer-head" }, h("h2", { text: text(lead.name, "Lead") }), closeButton(d)), body);
}

export async function openLead(id) {
  const lead = id === "pending" ? (state.pending ? pendingAsLead(state.pending) : null) : (state.leads.find((l) => l.id === id) ?? state.mine.get(id));
  if (!lead) return;
  const my = ++seq;
  openFor = id;
  const known = state.steps.get(id);
  if (lead.pending) { renderLead(lead, { steps: null, phase: "waiting" }); show(lead$()); return; }
  if (known?.length) { renderLead(lead, { steps: known, phase: "ok" }); show(lead$()); return; }
  renderLead(lead, { steps: null, phase: "loading" });
  show(lead$());
  const load = async () => {
    renderLead(lead, { steps: null, phase: "loading" });
    try {
      const r = await getLead(id);
      if (my !== seq) return;
      if (r.ok && Array.isArray(r.json.steps)) {
        state.steps.set(id, r.json.steps);
        renderLead(r.json.lead ?? lead, { steps: r.json.steps, phase: "ok" });
      } else renderLead(lead, { steps: null, phase: "error", onRetry: load });
    } catch { if (my === seq) renderLead(lead, { steps: null, phase: "error", onRetry: load }); }
  };
  await load();
}

/** The answer to a send arrived while the panel showed the pending lead: switch it to the real lead. */
export function swapPending(realId) { if (lead$().open && openFor === "pending") openLead(realId); }

export function openRecorded(run) {
  const lead = { ...(run.lead ?? { name: "Sample lead" }), seeded: false, id: "recorded", source: "website form" };
  seq++; openFor = null;
  renderLead(lead, { steps: run.steps ?? [], phase: "ok", recorded: run.label || "Recorded run" });
  show(lead$());
}

export function openHow() { show($("how-panel")); }

export function initPanels(labels) {
  for (const d of [lead$(), $("how-panel")]) {
    d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
    d.addEventListener("close", restoreFocus);
  }
  $("how-panel").querySelector("[data-close]").addEventListener("click", () => $("how-panel").close());
  const list = $("status-list");
  const rows = [
    [{ score: "hot", label: labels.hot }, "A clear project, a budget of US$5,000 or more, a start within 3 months, and the writer can decide."],
    [{ score: "warm", label: labels.warm }, "A real need we could serve, but the budget is missing or under US$5,000, the start is later, or the decision-maker is unclear."],
    [{ score: "cold", label: labels.cold }, "No fit: a very small budget, a job seeker, a vendor, an unrelated ask, or text that tries to instruct the AI."],
    [{ status: "spam", label: `${labels.cold}, ${String(labels.spam).toLowerCase()}` }, `The AI flagged ${String(labels.spam).toLowerCase()} or abuse. It is kept out of the CRM and gets no alert or reply.`],
    [{ status: "needs_review", label: labels.needs_review }, "The AI could not give a valid score. The lead is still saved, and a person decides."],
    [{ pending: false, score: "warm", label: labels.duplicate, dup: true }, "The same email was sent again, so the existing lead was updated instead of a second one being made."],
  ];
  list.replaceChildren(...rows.map(([l, words]) => h("li", {}, l.dup ? h("span", { class: "chip chip-pending" }, icon("shape-pending"), h("span", { text: l.label })) : chip(l), h("span", { text: words }))));
}
