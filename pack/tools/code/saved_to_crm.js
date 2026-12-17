// Step 6 (end): note the HubSpot id, say whether this was a duplicate (HubSpot's own isNew answer; the branch taken is the fallback), build the sheet row and write the texts the later steps send.
//@include lib_slack.js
//@include lib_compose.js
//@include lib_rows.js
const s = $('Settings').first().json;
const base = $('Pick owner').first().json;
const hubspotId = String($json.vid != null ? $json.vid : $json.id != null ? $json.id : '');
const S = { ...base, hubspotId, duplicate: typeof $json.isNew === 'boolean' ? !$json.isNew : $('Update contact').isExecuted, alertNeeded: base.needsReview || base.score === 'hot' };
const steps = { 'Received': 'done', 'Checked': 'done', 'Scored': S.needsReview ? 'needs review' : 'done', 'Spam check': 'done', 'Duplicate check': 'done', 'Saved to CRM': 'done', 'Added to sheet': 'done', 'Team alerted': S.alertNeeded ? 'pending' : 'skipped', 'Lead emailed': 'pending' };
const row = leadsRow(S, steps, S.needsReview ? 'Needs review' : 'In progress', new Date().toISOString());
return { json: { ...S, ...compose(S, s), row } };
