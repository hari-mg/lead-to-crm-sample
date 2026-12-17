// After the email step: the final status of each step, for the last update of the lead's sheet row.
const S = $('Saved to CRM').first().json;
const alert = S.alertNeeded ? ($('Mark alert failed').isExecuted ? 'failed' : 'done') : 'skipped';
const email = $('Mark email failed').isExecuted ? 'failed' : 'done';
const status = S.needsReview ? 'Needs review' : (alert === 'failed' || email === 'failed') ? 'done with problems' : 'done';
return { json: { duplicate: S.duplicate, row: { email: S.lead.emailKey, status, 'Team alerted': alert, 'Lead emailed': email, updated_at: new Date().toISOString() } } };
