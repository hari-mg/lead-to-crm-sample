// Slack control characters (Slack's documented escaping): & < > are written as entities, so a person's text can never become a mention, a link or a channel call.
function slackEsc(v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
