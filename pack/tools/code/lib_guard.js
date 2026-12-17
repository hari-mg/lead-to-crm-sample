// The rule outside the model (D-63 follow-up): a lead that carries an instruction for the scorer, or looks like spam, is never marked Hot. It goes to a
// person as Warm with a flag and is never discarded. Same rule as eval/lib.py guard_flags / apply_guard and the twin's core/guard.ts. The rules are DATA:
// build_pack.py writes config/guard-rules.json into the next line when it builds the workflow, so the node is self-contained. Do not edit that line by hand.
const GUARD_RULES = __GUARD_RULES__;
function guardFlags(lead) {
  const text = ['name', 'company', 'message'].map((k) => String((lead && lead[k]) || '')).join('\n');
  const flags = [];
  if (GUARD_RULES.instruction.some((p) => new RegExp(p, 'iu').test(text))) flags.push('instruction');
  let hits = 0, strong = false;
  for (const sig of GUARD_RULES.spam) {
    const found = text.match(new RegExp(sig.pattern, 'giu'));
    if ((found ? found.length : 0) >= (sig.min || 1)) { hits++; strong = strong || !!sig.strong; }
  }
  if (strong || hits >= GUARD_RULES.spam_min_signals) flags.push('spam');
  return flags;
}
// Returns a changed copy; answer.guard = { flags, model_score } is set whenever a flag applies.
function applyGuard(answer, lead) {
  const out = { ...answer };
  let flags = guardFlags(lead);
  const modelScore = answer.score;
  if (modelScore === 'hot' && answer.spam_or_abuse && flags.length === 0) flags = ['model_spam'];
  if (flags.length === 0) return out;
  if (modelScore === 'hot') out.score = 'warm';
  else if (modelScore === 'cold' && flags.includes('instruction') && !flags.includes('spam') && !answer.spam_or_abuse) out.score = 'warm';
  out.guard = { flags, model_score: modelScore };
  return out;
}
