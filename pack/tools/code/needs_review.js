// Step 3 failed (the AI request failed after its retries, or its answer stayed invalid): the lead is kept as Needs review, never dropped.
const lead = $('Check lead').first().json.lead;
const err = $json.error;
const why = $json.problem || (typeof err === 'string' ? err : err && (err.message || err.description)) || 'the AI step gave no answer';
return { json: { lead, needsReview: true, answer: null, reviewWhy: String(why).slice(0, 120) } };
