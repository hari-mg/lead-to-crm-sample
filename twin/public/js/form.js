// The form: samples, counter, send, and every way a send can end. Values are kept on every error.
import { h, $ } from "./dom.js";
import { icon } from "./icons.js";
import { state, emit } from "./state.js";
import { postLead } from "./api.js";
import { SAMPLES } from "./samples.js";
import { when, nextResetIso, sameEmail } from "./fmt.js";
import { toast } from "./toast.js";

const FIELDS = ["name", "email", "company", "message"];
const input = (k) => $(`f-${k}`);

export function initForm({ turnstile, board, panels }) {
  const form = $("lead-form"), submit = $("submit"), msgBox = $("form-message");

  const read = () => Object.fromEntries(FIELDS.map((k) => [k, input(k).value.trim()]));
  const updateCounter = () => {
    const n = input("message").value.length;
    $("m-count").textContent = `${n.toLocaleString()} of 1,000 characters.${n < 20 ? " Write at least 20." : ""}`;
  };
  function clearErrors() {
    for (const k of FIELDS) { const e = $(`e-${k}`); e.hidden = true; e.textContent = ""; input(k).removeAttribute("aria-invalid"); }
  }
  function setSending(on) {
    state.sending = on;
    submit.disabled = on;
    form.setAttribute("aria-busy", String(on));
    $("submit-label").textContent = on ? "Sending" : "Send lead";
    const old = submit.querySelector("svg");
    const next = icon(on ? "spinner" : "send", on ? "spinner" : "");
    old.replaceWith(next);
    if (!on && document.activeElement === document.body) submit.focus({ preventScroll: true });
  }

  /** The notice under the Send button: what happened, and the next step to click. */
  function notice(kind, title, ...body) {
    const ic = { success: "check", error: "alert", warn: "alert", info: "info" }[kind];
    msgBox.replaceChildren(h("div", { class: `notice notice-${kind}` }, icon(ic),
      h("div", { class: "notice-body" }, title ? h("p", { class: "notice-title", text: title }) : null, ...body)));
  }
  const actions = (...btns) => h("div", { class: "notice-actions" }, ...btns);
  const button = (label, fn, cls = "btn btn-secondary") => h("button", { type: "button", class: cls, onclick: fn }, label);
  const retry = () => button("Try again", () => form.requestSubmit(submit));
  const resetNote = (iso) => `It opens again at ${when(iso || nextResetIso())}, your time.`;

  // ---- samples and counter ----
  for (const b of document.querySelectorAll("[data-sample]")) {
    b.addEventListener("click", () => {
      const s = SAMPLES[b.dataset.sample];
      for (const o of document.querySelectorAll("[data-sample]")) o.setAttribute("aria-pressed", String(o === b));
      for (const k of FIELDS) input(k).value = s[k];
      clearErrors(); msgBox.replaceChildren(); updateCounter();
      toast(`${b.textContent} sample filled in. Press Send lead.`, 3500);
    });
  }
  input("message").addEventListener("input", updateCounter);
  updateCounter();

  // ---- ways a send can end ----
  function showLead(res) {
    const { lead, steps } = res.json;
    const dup = res.json.duplicate === true || res.json.message === state.labels.duplicate;
    state.mine.set(lead.id, lead);
    if (Array.isArray(steps) && steps.length) state.steps.set(lead.id, steps);
    if (dup) state.dups.add(lead.id);
    state.leads = [lead, ...state.leads.filter((l) => l.id !== lead.id)];
    panels.swapPending(lead.id);
    const label = lead.label || "Needs review";
    const lines = [h("p", { text: lead.reason || "" })];
    if (lead.status === "needs_review") {
      toast("Your lead was saved, but the AI could not score it. It shows as Needs review and a person decides.");
      notice("warn", "Saved as Needs review", h("p", { text: "The AI could not give a score, so a person decides. Nothing was lost: the lead is on the board." }),
        actions(button("See what happened", () => panels.openLead(lead.id))));
      return;
    }
    toast(dup ? `${state.labels.duplicate}: now ${label}.` : `Lead added: ${label}.`);
    if (lead.status === "spam") lines.push(h("p", { text: "It is kept out of the CRM and gets no alert or reply." }));
    notice("success", dup ? `${state.labels.duplicate}: ${label}` : `Lead added: ${label}`, ...lines,
      h("p", { text: `Suggested owner: ${lead.owner ?? "to be decided"}. It is at the top of the board.` }),
      actions(button("See the steps", () => panels.openLead(lead.id))));
  }

  function showCap(res) {
    const run = res.json.recorded_run ?? {};
    state.recorded = run;
    if (state.budget) state.budget = { ...state.budget, leads_left: 0 };
    toast(res.json.message ?? "Today's AI budget is used up.");
    notice("warn", "Recorded run", h("p", { text: res.json.message ?? "Today's AI budget is used up." }),
      h("p", { text: `${resetNote(res.json.resets_at)} Your details were not saved.` }),
      h("div", { class: "recorded" }, h("p", { class: "notice-title", text: run.label || "Recorded run" }),
        h("ol", { class: "run-steps" }, (run.steps ?? []).map((s) => h("li", {}, h("span", { text: s.step }), h("span", { class: "rs-status", text: s.status }))))),
      actions(button("Open the recorded run", () => panels.openRecorded(run))));
  }

  function showField(res) {
    const errors = res.json.errors && typeof res.json.errors === "object" ? res.json.errors : {};
    const keys = Object.keys(errors);
    if (!keys.length) {
      toast(res.json.message || "The form could not be read.");
      notice("error", "Please check the form", h("p", { text: res.json.message || "The form could not be read. Please reload the page and try again." }), actions(retry()));
      return;
    }
    const items = [];
    for (const k of keys) {
      const e = $(`e-${k}`);
      if (e) { e.textContent = String(errors[k]); e.hidden = false; input(k).setAttribute("aria-invalid", "true"); }
      items.push(h("li", {}, h("a", { href: `#f-${k}`, onclick: (ev) => { ev.preventDefault(); input(k)?.focus(); } }, String(errors[k]))));
    }
    toast(`${keys.length === 1 ? "One field needs" : `${keys.length} fields need`} a change. Your text is kept.`);
    notice("error", "Please check these before sending", h("ul", { class: "error-links" }, items));
    FIELDS.find((k) => errors[k]) && input(FIELDS.find((k) => errors[k])).focus();
  }

  function showFailure(res) {
    const j = res.json, s = res.status;
    if (s === 429) {
      toast(j.message || "You have reached today's limit.");
      notice("warn", "Daily limit reached", h("p", { text: j.message || "You have reached today's limit of leads." }), h("p", { text: `The count resets at ${when(j.resets_at || nextResetIso())}, your time.` }),
        h("a", { class: "btn btn-secondary", href: "#board" }, "Look through the board meanwhile"));
    } else if (s === 503) {
      toast(j.message || "The demo is busy today.");
      notice("warn", "The demo is full for today", h("p", { text: j.message || "The demo has reached its limit for today, so your lead was not processed." }), h("p", { text: resetNote(j.resets_at) }),
        actions(button("See how it works", () => panels.openHow())));
    } else if (s === 403) {
      toast(j.message || "The bot check did not pass.");
      notice("error", "Bot check did not pass", h("p", { text: j.message || "The bot check did not pass. Please try again." }), actions(retry()));
    } else {
      toast(j.message || "Something went wrong.");
      notice("error", "Something went wrong", h("p", { text: j.message || "Something went wrong on our side. Please try again in a moment." }), actions(retry()));
    }
  }

  // The same rules the server applies (it stays the judge): quick feedback without a round trip.
  function check(v) {
    const e = {};
    if (!v.name) e.name = "Please enter your name.";
    else if (v.name.length > 100) e.name = "Please keep your name under 100 characters.";
    if (!v.email) e.email = "Please enter your work email.";
    else if (v.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.email)) e.email = "That email address does not look right. Please check it, for example name@company.example.";
    if (v.company.length > 100) e.company = "Please keep the company name under 100 characters.";
    if (v.message.length < 20) e.message = `Please write at least 20 characters so we can understand your project (you wrote ${v.message.length}).`;
    else if (v.message.length > 1000) e.message = `Please keep your message to 1,000 characters or fewer (you wrote ${v.message.length}).`;
    return e;
  }

  // ---- send ----
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (state.sending) return;
    const values = read();
    clearErrors();
    const problems = check(values);
    if (Object.keys(problems).length) { showField({ json: { errors: problems } }); return; }
    if (state.config === null) { /* config not loaded yet: the bot check needs it */ await state.ready; }
    const token = turnstile.token();
    if (token === null) {
      const msg = turnstile.failed() ? "The bot check could not load. Check your connection and try again." : "The bot check is still loading. Please wait a moment, then press Send lead again.";
      toast(msg);
      notice("warn", "Bot check not ready", h("p", { text: msg }), actions(retry()));
      return;
    }
    const existing = state.leads.find((l) => !l.seeded && sameEmail(l.email, values.email));
    // The request leaves first; the screen updates while it is on its way.
    const sent = postLead({ ...values, turnstileToken: token });
    setSending(true);
    msgBox.replaceChildren();
    state.pending = { ...values };
    toast("Sending your lead. The AI is scoring it now.");
    board.render();
    board.startPolling();
    let res = null;
    try { res = await sent; } catch { res = null; }
    if (res === null) {
      const msg = "We could not reach the demo. Check your connection, then try again. Your text is kept.";
      toast(msg);
      notice("error", "Could not reach the demo", h("p", { text: msg }), actions(retry()));
    } else if (res.json.cap_reached) showCap(res);
    else if (res.json.lead && (res.status === 200 || res.status === 201)) showLead(res);
    else if (res.status === 400) showField(res);
    else showFailure(res);
    board.stopPolling();
    state.pending = null;
    turnstile.reset();
    setSending(false);
    board.render();
    if (res?.json.lead || res?.json.cap_reached) board.refresh({ quiet: true });
  });
}
