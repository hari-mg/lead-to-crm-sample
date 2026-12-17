// One row of the Leads tab. The column names are the tab's header row (see SETUP.md); the nine step columns carry the step names of SPEC section 4.
function leadsRow(S, steps, status, now) {
  const L = S.lead;
  return {
    received_at: L.receivedAt, email: L.emailKey, name: L.name, company: L.company || S.company || '', message: L.message, source: L.source,
    score: S.score, reason: S.reason, owner: S.owner, country: S.country || '', role: S.role || '',
    budget_usd: S.budgetUsd == null ? '' : S.budgetUsd, timeline: S.timeline || '', need: S.need || '',
    status, duplicate: S.duplicate ? 'Updated existing lead' : '',
    'Received': steps['Received'], 'Checked': steps['Checked'], 'Scored': steps['Scored'], 'Spam check': steps['Spam check'],
    'Duplicate check': steps['Duplicate check'], 'Saved to CRM': steps['Saved to CRM'], 'Added to sheet': steps['Added to sheet'],
    'Team alerted': steps['Team alerted'], 'Lead emailed': steps['Lead emailed'],
    hubspot_id: S.hubspotId || '', updated_at: now,
  };
}
