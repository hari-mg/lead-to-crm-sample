// Step 10, the error branch: collect the whole lead and what each step reached, for the Failed leads tab and the alert.
//@include lib_slack.js
const s = $('Settings').first().json;
const ran = (n) => { try { return $(n).isExecuted === true; } catch (e) { return false; } };
const first = ran('Saved to CRM') ? $('Saved to CRM').first().json : $('Pick owner').first().json;
const core = {};
for (const k of ['lead', 'needsReview', 'score', 'reason', 'spam', 'company', 'role', 'country', 'budgetUsd', 'timeline', 'need', 'owner', 'ownerSlackId', 'hubspotId', 'duplicate', 'guard', 'flagNote']) if (first[k] !== undefined) core[k] = first[k];
// spam is never alerted, whatever its score (the same rule as Lead intake and Replay)
core.alertNeeded = core.spam !== true && (core.needsReview === true || core.score === 'hot');
// the node that failed is the last of these that ran
const order = [['Find contact', 'Duplicate check'], ['Create contact', 'Saved to CRM'], ['Update contact', 'Saved to CRM'], ['Add to sheet', 'Added to sheet'], ['Add spam row', 'Added to sheet'], ['Alert team', 'Team alerted'], ['Mark alert failed', 'Team alerted'], ['Email lead', 'Lead emailed'], ['Mark email failed', 'Lead emailed'], ['Finish row', 'Added to sheet']];
let failedNode = 'Pick owner', failedStep = 'Duplicate check';
for (const [n, st] of order) if (ran(n)) { failedNode = n; failedStep = st; }
const steps = {
  'Received': 'done', 'Checked': 'done', 'Scored': core.needsReview ? 'needs review' : 'done', 'Spam check': 'done',
  'Duplicate check': core.spam ? 'skipped' : ran('Contact found?') ? 'done' : 'failed',
  'Saved to CRM': core.spam ? 'skipped' : ran('Saved to CRM') ? 'done' : failedStep === 'Saved to CRM' ? 'failed' : 'not run',
  'Added to sheet': ran('Alert needed?') || ran('Respond spam') ? 'done' : failedStep === 'Added to sheet' ? 'failed' : 'not run',
  'Team alerted': !core.alertNeeded ? 'skipped' : ran('Mark alert failed') ? 'failed' : ran('Alert team') ? 'done' : 'not run',
  'Lead emailed': core.spam ? 'skipped' : ran('Mark email failed') ? 'failed' : ran('Email lead') ? 'done' : 'not run',
};
const err = $json.error;
const error = String(typeof err === 'string' ? err : err && (err.message || err.description) ? (err.message || err.description) : err ? JSON.stringify(err) : 'unknown error').slice(0, 500);
const now = new Date().toISOString();
const runLink = String(s.n8nBaseUrl || '').replace(/\/$/, '') + '/workflow/' + $workflow.id + '/executions/' + $execution.id;
const row = { failed_at: now, email: core.lead.emailKey, name: core.lead.name, company: core.lead.company || core.company || '', failed_step: failedStep + ' (' + failedNode + ')', error, execution_id: String($execution.id), status: 'open', replayed_at: '', lead_json: JSON.stringify(core), steps_json: JSON.stringify(steps) };
const alertText = ':rotating_light: *A lead was not fully processed.*\n' + slackEsc(core.lead.name) + ', ' + slackEsc(core.lead.email) + '\nStopped at *' + failedStep + '* (' + failedNode + '): ' + slackEsc(error) + '\nThe whole lead is in the Failed leads tab. After the fix, run the Replay failed leads workflow.\nRun: ' + runLink + '\n_Sample project, made-up data._';
return { json: { row, alertText, failMessage: 'Lead ' + core.lead.email + ' failed at ' + failedNode + ': ' + error } };
