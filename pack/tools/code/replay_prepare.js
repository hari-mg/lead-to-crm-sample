// Replay: write the texts the Slack alert and the email use, and say which of the two still has to be sent.
// The input is the lead as read from the Failed leads tab, or the same lead after the CRM step.
//@include lib_slack.js
//@include lib_compose.js
const s = $('Settings').first().json;
const { failedEmail, core, steps } = $json;
return { json: {
  failedEmail, core, steps, ...compose({ ...core }, s),
  needAlert: core.spam !== true && core.alertNeeded === true && steps['Team alerted'] !== 'done',
  needEmail: core.spam !== true && steps['Lead emailed'] !== 'done',
} };
