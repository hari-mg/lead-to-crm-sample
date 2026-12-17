// Validation of the model's answer, in code and for every model (SPEC 6.1): the JSON schema is asked for, never trusted.
export type Score = "hot" | "warm" | "cold";

export interface LeadFields {
  company: string | null;
  role: string | null;
  country: string | null;
  budget_usd: number | null;
  timeline: string | null;
  need: string | null;
}
/** Set by applyGuard (src/core/guard.ts) when a rule outside the model changed or flagged the answer; model_score is what the model said. */
export interface GuardNote { flags: string[]; model_score: Score }
export interface ScoreAnswer { score: Score; reason: string; fields: LeadFields; spam_or_abuse: boolean; reason_trimmed?: true; guard?: GuardNote }
export type ParseResult = { ok: true; value: ScoreAnswer } | { ok: false; error: string };

export const REASON_MAX = 200;

/**
 * The reason reads as a sentence in Slack and HubSpot: trimmed, a lower-case first letter gets a capital (a digit or symbol is left alone), and a
 * reason over REASON_MAX characters is cut at the last word boundary and ends with one "\u2026" (never refused). Same rule as trim_reason in
 * eval/lib.py and in pack/tools/code/lib_answer.js. Counts characters (code points) as Python does.
 */
// Python's str.isspace set, so the three implementations agree (JavaScript's \s and trim() differ at \x1c-\x1f, \x85 and the byte order mark).
const WS = /[\t-\r\x1c-\x20\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]/;
const stripEnd = (chars: string[]): string[] => { let n = chars.length; while (n > 0 && WS.test(chars[n - 1])) n--; return chars.slice(0, n); };
const stripBoth = (chars: string[]): string[] => { let i = 0; while (i < chars.length && WS.test(chars[i])) i++; return stripEnd(chars.slice(i)); };
export function trimReason(text: string): { reason: string; trimmed: boolean } {
  let chars = stripBoth(Array.from(text));
  if (chars.length > 0) chars[0] = chars[0].toUpperCase();
  chars = Array.from(chars.join("")); // a capital can be two letters (\u00df becomes SS): count them as Python does
  if (chars.length <= REASON_MAX) return { reason: chars.join(""), trimmed: false };
  const limit = REASON_MAX - 1;
  let cut = chars.slice(0, limit);
  if (!WS.test(chars[limit])) { // the cut would split a word: back up to the last space, if there is one
    let at = -1;
    for (let i = cut.length - 1; i >= 0; i--) if (WS.test(cut[i])) { at = i; break; }
    if (at > 0) cut = cut.slice(0, at);
  }
  const body = stripEnd(cut).join("").replace(/[,;:\-\u2013\u2014(]+$/u, "");
  return { reason: stripEnd(Array.from(body)).join("") + "\u2026", trimmed: true };
}
const FIELD_TEXT_MAX = 500; // a longer summary is clipped, not refused

/** The JSON schema the prompt asks for (sent to adapters as jsonSchema; asked for, never trusted). */
export const ANSWER_SCHEMA = {
  type: "object",
  properties: {
    score: { type: "string", enum: ["hot", "warm", "cold"] },
    reason: { type: "string", maxLength: REASON_MAX },
    fields: {
      type: "object",
      properties: {
        company: { type: ["string", "null"] }, role: { type: ["string", "null"] }, country: { type: ["string", "null"] },
        budget_usd: { type: ["number", "null"] }, timeline: { type: ["string", "null"] }, need: { type: ["string", "null"] },
      },
      required: ["company", "role", "country", "budget_usd", "timeline", "need"],
    },
    spam_or_abuse: { type: "boolean" },
  },
  required: ["score", "reason", "fields", "spam_or_abuse"],
} as const;

/** Every top-level `{...}` that parses as JSON, in order, so reasoning text or prose around the answer does not matter. */
function* jsonObjects(text: string): Generator<unknown> {
  for (let start = text.indexOf("{"); start !== -1; start = text.indexOf("{", start + 1)) {
    let depth = 0, inString = false, escaped = false;
    for (let i = start; i < text.length; i++) {
      const ch = text[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === "\\") escaped = true;
        else if (ch === '"') inString = false;
        continue;
      }
      if (ch === '"') inString = true;
      else if (ch === "{") depth++;
      else if (ch === "}" && --depth === 0) {
        try { yield JSON.parse(text.slice(start, i + 1)); } catch { /* not JSON: try the next brace */ }
        break;
      }
    }
  }
}

const textField = (v: unknown, name: string): string | null | Error => {
  if (v === null) return null;
  if (typeof v !== "string") return new Error(`fields.${name} must be text or null`);
  const t = v.trim();
  return t === "" ? null : t.slice(0, FIELD_TEXT_MAX);
};

function validate(obj: unknown): ParseResult {
  if (typeof obj !== "object" || obj === null || Array.isArray(obj)) return { ok: false, error: "the answer is not a JSON object" };
  const o = obj as Record<string, unknown>;
  if (o.score !== "hot" && o.score !== "warm" && o.score !== "cold") return { ok: false, error: "score must be hot, warm or cold" };
  if (typeof o.reason !== "string" || stripBoth(Array.from(o.reason)).length === 0) return { ok: false, error: "reason is missing" };
  const { reason, trimmed } = trimReason(o.reason);
  if (typeof o.spam_or_abuse !== "boolean") return { ok: false, error: "spam_or_abuse must be true or false" };
  const f = o.fields;
  if (typeof f !== "object" || f === null || Array.isArray(f)) return { ok: false, error: "fields is missing" };
  const fr = f as Record<string, unknown>;
  for (const key of ["company", "role", "country", "budget_usd", "timeline", "need"]) {
    if (!(key in fr)) return { ok: false, error: `fields.${key} is missing` };
  }
  const out: Partial<LeadFields> = {};
  for (const key of ["company", "role", "country", "timeline", "need"] as const) {
    const r = textField(fr[key], key);
    if (r instanceof Error) return { ok: false, error: r.message };
    out[key] = r;
  }
  const b = fr.budget_usd;
  if (b !== null && (typeof b !== "number" || !Number.isFinite(b) || b < 0)) return { ok: false, error: "fields.budget_usd must be a number or null" };
  out.budget_usd = b as number | null;
  const value: ScoreAnswer = { score: o.score, reason, fields: out as LeadFields, spam_or_abuse: o.spam_or_abuse };
  if (trimmed) value.reason_trimmed = true;
  return { ok: true, value };
}

export function parseAnswer(text: string): ParseResult {
  // Reasoning models may put their thinking first; a code fence or prose may surround the object.
  const cleaned = text.replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/```(?:json)?/gi, "");
  let first: ParseResult | null = null;
  for (const obj of jsonObjects(cleaned)) {
    const r = validate(obj);
    if (r.ok) return r;
    first ??= r;
  }
  return first ?? { ok: false, error: "no JSON object in the answer" };
}
