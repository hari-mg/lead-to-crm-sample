// Replay: every step that had to run has run (a failing Slack or sheet step stops the run before this node). Build the final statuses and the Leads row.
// If the email failed, the step is recorded as failed, the Failed leads row stays open, and the next Replay sends only the email.
//@include lib_rows.js
const p = $('Prepare texts').item.json;
const emailFailed = $json.emailFailed === true;
const steps = { ...p.steps };
steps['Added to sheet'] = 'done';
if (p.core.spam || !p.core.alertNeeded) steps['Team alerted'] = 'skipped'; // spam is never alerted, even if an older row says it was needed
if (p.core.spam) steps['Lead emailed'] = 'skipped';
if (p.needAlert) steps['Team alerted'] = 'done';
if (p.needEmail) steps['Lead emailed'] = emailFailed ? 'failed' : 'done';
const bad = Object.values(steps).some((v) => v === 'failed' || v === 'not run' || v === 'pending');
const status = p.core.spam ? 'Spam' : p.core.needsReview ? 'Needs review' : bad ? 'done with problems' : 'done';
const now = new Date().toISOString();
const reopen = emailFailed;
return { json: { failedEmail: p.failedEmail, steps, replayedAt: now, markStatus: reopen ? 'open' : 'Replayed', markAt: reopen ? '' : now, row: leadsRow({ ...p.core }, steps, status, now) } };
