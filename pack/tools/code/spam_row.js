// Step 4: spam or abuse. Only the sheet row is written; HubSpot, Slack and the email are skipped.
//@include lib_rows.js
const S = $json;
const steps = { 'Received': 'done', 'Checked': 'done', 'Scored': 'done', 'Spam check': 'done', 'Duplicate check': 'skipped', 'Saved to CRM': 'skipped', 'Added to sheet': 'done', 'Team alerted': 'skipped', 'Lead emailed': 'skipped' };
return { json: { ...S, row: leadsRow(S, steps, 'Spam', new Date().toISOString()) } };
