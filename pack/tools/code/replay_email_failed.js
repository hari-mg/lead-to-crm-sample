// Replay: the confirmation email could not be sent. Say so and carry on: the lead's alert and CRM steps are already recorded as done.
const err = $json.error;
const why = typeof err === 'string' ? err : err && (err.message || err.description) ? (err.message || err.description) : 'the email step failed';
return { json: { emailFailed: true, emailError: String(why).slice(0, 200) } };
