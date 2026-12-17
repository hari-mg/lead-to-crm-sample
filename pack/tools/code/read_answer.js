// Step 3, Scored (second half): read the model's answer and check its shape. Bad JSON gets one more call, then Needs review.
// A valid answer then goes through the guard (lib_guard.js) with the lead's own text, before its score drives anything.
//@include lib_answer.js
//@include lib_guard.js
const lead = $('Check lead').first().json.lead;
const text = contentOf($json);
const checked = text ? parseAnswer(text) : { ok: false, error: 'the answer is empty' };
if (checked.ok) return { json: { ok: true, lead, answer: applyGuard(checked.value, lead) } };
return { json: { ok: false, retry: $runIndex === 0, problem: checked.error, lead } };
