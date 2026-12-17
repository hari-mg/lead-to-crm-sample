// Follow-up nudge: of the Hot leads in the sheet, keep those with no recorded contact, not nudged before, and older than the window.
//@include lib_slack.js
const s = $('Settings').first().json;
const windowMs = Number(s.followUpWindowHours) * 3600 * 1000;
const cutoff = Date.now() - windowMs;
let ids = s.ownerSlackIds;
if (typeof ids === 'string') { try { ids = JSON.parse(ids); } catch (e) { ids = {}; } }
const blank = (v) => v === undefined || v === null || String(v).trim() === '';
const out = [];
$input.all().forEach((it, i) => {
  const r = it.json;
  if (blank(r.email) || String(r.score).trim().toLowerCase() !== 'hot') return;
  if (String(r.status || '').trim().toLowerCase() === 'spam') return;
  if (!blank(r.contacted_at) || !blank(r.nudged_at)) return;
  const at = Date.parse(r.received_at);
  if (!Number.isFinite(at) || at > cutoff) return;
  const mins = Math.max(1, Math.round((Date.now() - at) / 60000));
  const span = mins < 120 ? mins + ' minutes' : Math.round(mins / 60) + ' hours';
  const owner = blank(r.owner) ? s.ownerDefault : String(r.owner);
  const who = slackEsc(r.name) + (r.company ? ' (' + slackEsc(r.company) + ')' : '') + ', ' + slackEsc(r.email);
  const mention = ids && ids[owner] ? ' (<@' + ids[owner] + '>)' : '';
  const text = ':alarm_clock: *Follow-up needed.* ' + slackEsc(owner) + mention + ', this Hot lead has had no recorded contact for about ' + span + '.\n' + who + '\n' + slackEsc(r.reason || '') + '\nWrite a date in the contacted_at column of the Leads tab once you have reached out.\n_Sample project, made-up data._';
  out.push({ json: { email: String(r.email).trim().toLowerCase(), text }, pairedItem: { item: i } });
});
return out;
