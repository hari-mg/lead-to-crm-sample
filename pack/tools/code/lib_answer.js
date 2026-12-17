// Reads the model's answer exactly like the live demo's twin/src/core/answer.ts (parseAnswer): tolerant of fences, reasoning text and chatter
// around the JSON, strict about the shape. tests/fixtures/answer_cases.json runs the same cases through this code and through the twin.
const REASON_MAX = 200;
// The reason reads as a sentence in Slack and HubSpot: trimmed, a lower-case first letter gets a capital (a digit or symbol is left alone), and a reason over
// REASON_MAX characters is cut at the last word boundary and ends with one "\u2026" (never refused). The rule is eval/lib.py trim_reason, copied step by step:
// characters are counted as Python counts them (code points, not UTF-16 units) and whitespace is Python's str.isspace (JS \s differs at \x1c-\x1f, \x85 and \ufeff).
const WS = /[\t-\r\x1c-\x20\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]/;
const stripEnd = (chars) => { let n = chars.length; while (n > 0 && WS.test(chars[n - 1])) n--; return chars.slice(0, n); };
const stripBoth = (chars) => { let i = 0; while (i < chars.length && WS.test(chars[i])) i++; return stripEnd(chars.slice(i)); };
function trimReason(text) {
  let chars = stripBoth(Array.from(text));
  if (chars.length > 0) chars[0] = chars[0].toUpperCase();
  chars = Array.from(chars.join('')); // a capital can be two letters (\u00df becomes SS): count them as Python does
  if (chars.length <= REASON_MAX) return { reason: chars.join(''), trimmed: false };
  const limit = REASON_MAX - 1;
  let cut = chars.slice(0, limit);
  if (!WS.test(chars[limit])) { // the cut would split a word: back up to the last space, if there is one
    let at = -1;
    for (let i = cut.length - 1; i >= 0; i--) if (WS.test(cut[i])) { at = i; break; }
    if (at > 0) cut = cut.slice(0, at);
  }
  const body = stripEnd(cut).join('').replace(/[,;:\-\u2013\u2014(]+$/, '');
  return { reason: stripEnd(Array.from(body)).join('') + '\u2026', trimmed: true };
}
const FIELD_TEXT_MAX = 500; // a longer summary is clipped, not refused
function contentOf(r) {
  const m = r && r.choices && r.choices[0] && r.choices[0].message;
  const c = m && m.content;
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) return c.map((p) => (p && typeof p.text === 'string' ? p.text : '')).join('');
  return '';
}
// Every top-level {...} that parses as JSON, in order, so reasoning text or prose around the answer does not matter.
function jsonObjects(text) {
  const found = [];
  for (let start = text.indexOf('{'); start !== -1; start = text.indexOf('{', start + 1)) {
    let depth = 0, inString = false, escaped = false;
    for (let i = start; i < text.length; i++) {
      const ch = text[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') inString = false;
        continue;
      }
      if (ch === '"') inString = true;
      else if (ch === '{') depth++;
      else if (ch === '}' && --depth === 0) {
        try { found.push(JSON.parse(text.slice(start, i + 1))); } catch (e) { /* not JSON: try the next brace */ }
        break;
      }
    }
  }
  return found;
}
function textField(v, name) {
  if (v === null) return { value: null };
  if (typeof v !== 'string') return { error: 'fields.' + name + ' must be text or null' };
  const t = v.trim();
  return { value: t === '' ? null : t.slice(0, FIELD_TEXT_MAX) };
}
function validateAnswer(obj) {
  if (typeof obj !== 'object' || obj === null || Array.isArray(obj)) return { ok: false, error: 'the answer is not a JSON object' };
  const o = obj;
  if (o.score !== 'hot' && o.score !== 'warm' && o.score !== 'cold') return { ok: false, error: 'score must be hot, warm or cold' };
  if (typeof o.reason !== 'string' || stripBoth(Array.from(o.reason)).length === 0) return { ok: false, error: 'reason is missing' };
  const { reason, trimmed } = trimReason(o.reason);
  if (typeof o.spam_or_abuse !== 'boolean') return { ok: false, error: 'spam_or_abuse must be true or false' };
  const f = o.fields;
  if (typeof f !== 'object' || f === null || Array.isArray(f)) return { ok: false, error: 'fields is missing' };
  for (const key of ['company', 'role', 'country', 'budget_usd', 'timeline', 'need']) {
    if (!(key in f)) return { ok: false, error: 'fields.' + key + ' is missing' };
  }
  const out = {};
  for (const key of ['company', 'role', 'country', 'timeline', 'need']) {
    const r = textField(f[key], key);
    if (r.error) return { ok: false, error: r.error };
    out[key] = r.value;
  }
  const b = f.budget_usd;
  if (b !== null && (typeof b !== 'number' || !Number.isFinite(b) || b < 0)) return { ok: false, error: 'fields.budget_usd must be a number or null' };
  out.budget_usd = b;
  const value = { score: o.score, reason, fields: out, spam_or_abuse: o.spam_or_abuse };
  if (trimmed) value.reason_trimmed = true;
  return { ok: true, value };
}
function parseAnswer(text) {
  // Reasoning models may put their thinking first; a code fence or prose may surround the object.
  const cleaned = String(text).replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/```(?:json)?/gi, '');
  let first = null;
  for (const obj of jsonObjects(cleaned)) {
    const r = validateAnswer(obj);
    if (r.ok) return r;
    if (first === null) first = r;
  }
  return first || { ok: false, error: 'no JSON object in the answer' };
}
