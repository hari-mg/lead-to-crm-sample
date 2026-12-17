// The rule outside the model (D-63 follow-up): a lead that carries an instruction for the scorer, or looks like spam, is never Hot.
// It goes to a person as Warm with a flag and is never discarded. Same rule as guard_flags / apply_guard in eval/lib.py and
// pack/tools/code/lib_guard.js. The patterns are data in config/guard-rules.json, shared by all three.
import rules from "../../../config/guard-rules.json";
import type { ScoreAnswer } from "./answer";

export interface GuardLead { name?: string; company?: string; message?: string }
interface SpamSignal { pattern: string; min?: number; strong?: boolean }

// Compiled once. "g" so matchAll counts every hit; "i" because every pattern is case-insensitive; "u" so a character outside the basic plane
// counts as one character in a "{0,30}" gap, as it does in Python. Every pattern compiles with all three (checked by the test below).
const INSTRUCTION = rules.instruction.map((p) => new RegExp(p, "giu"));
const SPAM = (rules.spam as SpamSignal[]).map((s) => ({ re: new RegExp(s.pattern, "giu"), min: s.min ?? 1, strong: Boolean(s.strong) }));

/** Flags for a lead's own text (name, company, message): "instruction" when it tries to instruct the scorer, "spam" when it carries enough spam signals. */
export function guardFlags(lead: GuardLead): string[] {
  const text = [lead.name, lead.company, lead.message].map((v) => (v == null ? "" : String(v))).join("\n");
  const flags: string[] = [];
  if (INSTRUCTION.some((re) => text.search(re) !== -1)) flags.push("instruction");
  let hits = 0;
  let strong = false;
  for (const s of SPAM) {
    if ([...text.matchAll(s.re)].length >= s.min) { hits++; strong ||= s.strong; }
  }
  if (strong || hits >= rules.spam_min_signals) flags.push("spam");
  return flags;
}

/**
 * Never Hot for a lead that carries an instruction or looks like spam. A Cold lead that carries an instruction (and is not spam, and the
 * model did not call it spam) is raised to Warm for the same reason. Returns a changed copy; guard = { flags, model_score } is set whenever
 * a flag applies, so the model's own score stays visible.
 */
export function applyGuard(answer: ScoreAnswer, lead: GuardLead): ScoreAnswer {
  const out: ScoreAnswer = { ...answer };
  let flags = guardFlags(lead);
  const modelScore = answer.score;
  if (modelScore === "hot" && answer.spam_or_abuse && flags.length === 0) flags = ["model_spam"];
  if (flags.length === 0) return out;
  if (modelScore === "hot") out.score = "warm";
  else if (modelScore === "cold" && flags.includes("instruction") && !flags.includes("spam") && !answer.spam_or_abuse) out.score = "warm";
  out.guard = { flags, model_score: modelScore };
  return out;
}
