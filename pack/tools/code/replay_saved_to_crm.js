// Replay: the CRM step ran now. Note the HubSpot id and that the two steps are done.
const base = $('Loop over leads').item.json;
const hubspotId = String($json.vid != null ? $json.vid : $json.id != null ? $json.id : '');
return { json: { failedEmail: base.failedEmail, core: { ...base.core, hubspotId }, steps: { ...base.steps, 'Duplicate check': 'done', 'Saved to CRM': 'done' } } };
