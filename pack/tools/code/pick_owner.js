// Steps 3 to 4 (end): put the answer in one flat shape, pick the suggested owner by region, read the spam flag.
//@include lib_region.js
const s = $('Settings').first().json;
const lead = $json.lead;
const needsReview = $json.needsReview === true;
const a = $json.answer;
const f = a ? a.fields : { company: null, role: null, country: null, budget_usd: null, timeline: null, need: null };
const owner = ownerFor(f.country, s);
// A guarded answer (an instruction or spam signals in the lead's own text, see lib_guard.js) is Warm and goes to a person; say so where people read the reason.
// The note goes behind the reason when it still fits in 200 characters; otherwise the reason stays as it is and flagNote carries it to the HubSpot message.
let reason = needsReview ? ('Needs review: ' + $json.reviewWhy + '.').slice(0, 200) : a.reason;
const guard = (a && a.guard) || null;
let flagNote = '';
if (guard) {
  const note = '[Flagged: ' + guard.flags.join(', ') + '; the model said ' + guard.model_score + ']';
  if ((reason + ' ' + note).length <= 200) reason = reason + ' ' + note; else flagNote = note;
}
let slackIds = s.ownerSlackIds;
if (typeof slackIds === 'string') { try { slackIds = JSON.parse(slackIds); } catch (e) { slackIds = {}; } }
return { json: {
  lead, needsReview,
  score: needsReview ? 'needs_review' : a.score,
  reason, guard, flagNote,
  spam: !needsReview && a.spam_or_abuse === true,
  company: f.company, role: f.role, country: f.country, budgetUsd: f.budget_usd, timeline: f.timeline, need: f.need,
  owner, ownerSlackId: (slackIds && slackIds[owner]) || '',
} };
