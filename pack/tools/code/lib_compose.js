// Texts for the Slack alert and the confirmation email. One source for Lead intake and Replay, so a replayed step reads the same.
// Every value that came from a visitor, the AI or a sheet goes through slackEsc (lib_slack.js) before it enters Slack text.
function usd(n) { return n == null || n === '' ? 'not stated' : 'US$' + Number(n).toLocaleString('en-US'); }
function firstName(name) { return String(name || '').trim().split(/\s+/)[0] || 'there'; }
function compose(S, s) {
  const lead = S.lead;
  const company = S.company || lead.company || '';
  const who = slackEsc(lead.name) + (company ? ' (' + slackEsc(company) + ')' : '') + ', ' + slackEsc(lead.email);
  const mention = S.ownerSlackId ? ' (<@' + S.ownerSlackId + '>)' : '';
  const link = S.hubspotId && s.hubspotContactUrl ? '\nHubSpot: <' + String(s.hubspotContactUrl).replace('{id}', S.hubspotId) + '|open contact>' : '';
  const dup = S.duplicate ? '\n_Updated existing lead: this email was already in the CRM._' : '';
  const alertText = S.needsReview
    ? ':warning: *Needs review.* The AI could not score this lead, so a person should read it.\n' + who + '\n' + slackEsc(S.reason) + '\nSuggested owner: *' + slackEsc(S.owner) + '*' + mention + link + dup + '\n_Sample project, made-up data._'
    : ':fire: *Hot lead* for *' + slackEsc(S.owner) + '*' + mention + '\n' + who + '\n' + slackEsc(S.reason) + '\nBudget: ' + usd(S.budgetUsd) + ' | Timeline: ' + slackEsc(S.timeline || 'not stated') + ' | Need: ' + slackEsc(S.need || 'not stated') + link + dup + '\n_Sample project, made-up data._';
  const emailSubject = 'We got your message, ' + firstName(lead.name);
  // A fixed thank-you: it never repeats what the visitor typed, so the form cannot be used to send text to someone else's address.
  const emailBody = 'Hi ' + firstName(lead.name) + ',\n\nThanks for getting in touch with ' + (s.businessName || 'us') + '. We have your message, and someone will reply within one working day.\n\nBest wishes,\nThe ' + (s.businessName || 'team') + '\n\n(Sample project, made-up data. This is not a real business.)';
  return { alertText, emailSubject, emailBody };
}
