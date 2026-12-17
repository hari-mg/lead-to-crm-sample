// Step 2, Checked: plain messages per field, nothing is saved when a field is wrong.
const raw = $json.body && typeof $json.body === 'object' && !Array.isArray($json.body) ? $json.body : {};
const text = (v) => (typeof v === 'string' ? v : v == null ? '' : String(v)).trim();
const lead = { name: text(raw.name), email: text(raw.email), company: text(raw.company), message: text(raw.message), source: text(raw.source) || 'website form' };
const errors = {};
if (!lead.name) errors.name = 'Please enter your name.';
else if (lead.name.length > 100) errors.name = 'Please keep the name to 100 characters or fewer.';
if (!lead.email) errors.email = 'Please enter your work email.';
else if (lead.email.length > 254 || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/.test(lead.email)) errors.email = 'That email address does not look right. Please check it.';
if (lead.company.length > 100) errors.company = 'Please keep the company name to 100 characters or fewer.';
if (lead.message.length < 20) errors.message = 'Please write at least 20 characters about your project.';
else if (lead.message.length > 1000) errors.message = 'Please keep the message to 1,000 characters or fewer.';
lead.emailKey = lead.email.toLowerCase();
lead.receivedAt = new Date().toISOString();
return { json: { valid: Object.keys(errors).length === 0, errors, lead } };
