// Replay failed leads: turn each open row of the Failed leads tab back into the lead and the status of each step.
// Input: the rows of the Leads tab (node "Read Leads"). The open rows come from the node "Read failed leads".
// A lead whose Leads row is already `done`, written for this submission or a later one, is flagged alreadyDone: Replay then sends nothing again.
const leadsRows = $input.all().map((it) => it.json);
const failedRows = $('Read failed leads').all().map((it) => it.json);
const key = (v) => String(v == null ? '' : v).trim().toLowerCase();
const alreadySaved = (core) => {
  const at = Date.parse(core.lead.receivedAt);
  return Number.isFinite(at) && leadsRows.some((l) => key(l.email) === core.lead.emailKey && key(l.status) === 'done' && Date.parse(l.received_at) >= at);
};
const out = [];
for (const r of failedRows) {
  if (key(r.status) !== 'open' || !r.email) continue;
  try {
    const core = JSON.parse(r.lead_json);
    const steps = JSON.parse(r.steps_json);
    if (!core || !core.lead || !core.lead.emailKey || !steps) throw new Error('the row has no lead');
    out.push({ json: { failedEmail: String(r.email), readable: true, core, steps, alreadyDone: alreadySaved(core), error: String(r.error || '') } });
  } catch (e) {
    out.push({ json: { failedEmail: String(r.email), readable: false, problem: String(e.message || e).slice(0, 200) } });
  }
}
return out;
