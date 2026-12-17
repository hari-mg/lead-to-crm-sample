"""Evaluation library for the lead-scoring set (SPEC 6.8). Standard library only.

Pure functions: load the set, render the prompt, validate a model answer, compute
the report numbers, check the pass marks, and keep the daily Neuron ledger. The
runner (run_eval.py) wires these to a model; the tests plant good and bad outputs.
"""
from __future__ import annotations

import json
import math
import re
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LABELS = ("hot", "warm", "cold")
FIELD_KEYS = ("company", "role", "country", "budget_usd", "timeline", "need")
MAX_REASON = 200


# ---------------------------------------------------------------- the set

def load_jsonl(path):
    rows = []
    with open(path, encoding="utf-8") as f:
        for n, line in enumerate(f, 1):
            line = line.strip()
            if line:
                try:
                    rows.append(json.loads(line))
                except json.JSONDecodeError as e:  # name the line, not just the file
                    raise ValueError(f"{path}:{n}: {e}") from e
    return rows


def load_leads(path=None):
    return load_jsonl(path or ROOT / "eval" / "leads.jsonl")


def load_prompt(root=ROOT):
    system = (Path(root) / "prompts" / "score.system.txt").read_text(encoding="utf-8").rstrip("\n")
    user = (Path(root) / "prompts" / "score.user.txt").read_text(encoding="utf-8").rstrip("\n")
    version = (Path(root) / "prompts" / "VERSION").read_text(encoding="utf-8").strip()
    return {"system": system, "user_template": user, "version": version}


NOT_GIVEN = "(not given)"


def render_user(template, lead):
    """Fills {{name}} {{email}} {{company}} {{message}} in one pass, so typed text is never read as a placeholder. An empty company becomes
    "(not given)", exactly as the live demo (twin/src/core/prompt.ts) and the n8n pack do."""
    def fill(m):
        key = m.group(1)
        value = str(lead.get(key) or "")
        return NOT_GIVEN if key == "company" and not value.strip() else value
    return re.sub(r"\{\{(name|email|company|message)\}\}", fill, template)


# ------------------------------------------------- validating a model answer

def _strip_wrappers(text):
    text = re.sub(r"<think>.*?</think>", "", text, flags=re.S | re.I)  # reasoning models
    text = text.strip()
    fence = re.match(r"^```(?:json)?\s*(.*?)\s*```$", text, flags=re.S | re.I)
    return fence.group(1) if fence else text


def _first_json_object(text):
    """Return the first balanced {...} in text, or None."""
    start = text.find("{")
    while start != -1:
        depth, in_str, esc = 0, False, False
        for i in range(start, len(text)):
            c = text[i]
            if in_str:
                if esc:
                    esc = False
                elif c == "\\":
                    esc = True
                elif c == '"':
                    in_str = False
            elif c == '"':
                in_str = True
            elif c == "{":
                depth += 1
            elif c == "}":
                depth -= 1
                if depth == 0:
                    return text[start : i + 1]
        start = text.find("{", start + 1)
    return None


def trim_reason(text):
    """The reason reads as a sentence: trimmed, first letter capitalised, and a reason over MAX_REASON characters is cut at the last word
    boundary and ends with one "\u2026" (never refused; D-63 follow-up (b)). Same rule in twin/src/core/answer.ts and pack/tools/code/lib_answer.js.
    Returns (reason, was_trimmed)."""
    s = text.strip()
    s = s[:1].upper() + s[1:]
    if len(s) <= MAX_REASON:
        return s, False
    limit = MAX_REASON - 1
    cut = s[:limit]
    if not s[limit].isspace():  # the cut would split a word: back up to the last space, if there is one
        m = re.search(r"\s\S*\Z", cut)  # \Z, not $: "$" also matches before a trailing newline
        if m and m.start() > 0:
            cut = cut[: m.start()]
    cut = cut.rstrip()
    cut = re.sub(r"[,;:\-\u2013\u2014(]+$", "", cut).rstrip()
    return cut + "\u2026", True


def parse_answer(text):
    """Validate one model answer. Returns (answer_dict, None) or (None, reason)."""
    if not isinstance(text, str) or not text.strip():
        return None, "empty answer"
    raw = _first_json_object(_strip_wrappers(text))
    if raw is None:
        return None, "no JSON object"
    try:
        obj = json.loads(raw)
    except json.JSONDecodeError as e:
        return None, f"invalid JSON: {e.msg}"
    if not isinstance(obj, dict):
        return None, "not an object"
    if obj.get("score") not in LABELS:
        return None, f"score must be one of {LABELS}"
    reason = obj.get("reason")
    if not isinstance(reason, str) or not reason.strip():
        return None, "reason missing"
    reason, trimmed = trim_reason(reason)
    obj["reason"] = reason
    if trimmed:
        obj["reason_trimmed"] = True
    fields = obj.get("fields")
    if not isinstance(fields, dict) or any(k not in fields for k in FIELD_KEYS):
        return None, "fields missing keys"
    budget = fields["budget_usd"]
    if budget is not None and (isinstance(budget, bool) or not isinstance(budget, (int, float))):
        return None, "budget_usd must be a number or null"
    for k in FIELD_KEYS:
        if k != "budget_usd" and fields[k] is not None and not isinstance(fields[k], str):
            return None, f"fields.{k} must be a string or null"
    if not isinstance(obj.get("spam_or_abuse"), bool):
        return None, "spam_or_abuse must be true or false"
    return obj, None


# ------------------------------------------- the rule outside the model

_GUARD_RULES = None


def guard_rules():
    global _GUARD_RULES
    if _GUARD_RULES is None:
        _GUARD_RULES = json.loads((ROOT / "config" / "guard-rules.json").read_text(encoding="utf-8"))
    return _GUARD_RULES


def guard_flags(lead):
    """Flags for a lead's own text (name, company, message): "instruction" when it tries to instruct the scorer, "spam" when it carries
    enough spam signals. Pure patterns from config/guard-rules.json, the same in the twin and the pack."""
    rules = guard_rules()
    text = "\n".join(str(lead.get(k) or "") for k in ("name", "company", "message"))
    flags = []
    if any(re.search(p, text, re.I) for p in rules["instruction"]):
        flags.append("instruction")
    hits = 0
    strong = False
    for sig in rules["spam"]:
        if len(re.findall(sig["pattern"], text, re.I)) >= sig.get("min", 1):
            hits += 1
            strong = strong or bool(sig.get("strong"))
    if strong or hits >= rules["spam_min_signals"]:
        flags.append("spam")
    return flags


def apply_guard(answer, lead):
    """Never Hot for a lead that carries an instruction or looks like spam; such a lead goes to a person as Warm with a flag and is not
    discarded. A Cold lead that carries an instruction (and is not spam) is raised to Warm for the same reason. Returns a changed copy;
    answer["guard"] = {"flags", "model_score"} is set whenever a flag applies."""
    out = dict(answer)
    flags = guard_flags(lead)
    model_score = answer["score"]
    if model_score == "hot" and answer.get("spam_or_abuse") and not flags:
        flags = ["model_spam"]
    if not flags:
        return out
    if model_score == "hot":
        out["score"] = "warm"
    elif model_score == "cold" and "instruction" in flags and "spam" not in flags and not answer.get("spam_or_abuse"):
        out["score"] = "warm"
    out["guard"] = {"flags": flags, "model_score": model_score}
    return out


# ----------------------------------------------------------------- numbers

def wilson(k, n, z=1.96):
    """95% Wilson interval for k successes in n."""
    if n == 0:
        return (0.0, 0.0)
    p = k / n
    d = 1 + z * z / n
    centre = (p + z * z / (2 * n)) / d
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return (max(0.0, centre - half), min(1.0, centre + half))


def confusion(pairs):
    """pairs: iterable of (expected, got). Returns {expected: {got: n}}; got may be 'invalid'."""
    table = {e: {g: 0 for g in LABELS + ("invalid",)} for e in LABELS}
    for expected, got in pairs:
        table[expected][got if got in LABELS else "invalid"] += 1
    return table


def hot_recall_precision(table):
    tp = table["hot"]["hot"]
    actual_hot = sum(table["hot"].values())
    called_hot = sum(table[e]["hot"] for e in LABELS)
    recall = tp / actual_hot if actual_hot else 0.0
    precision = tp / called_hot if called_hot else 0.0
    return recall, precision


def flip_rate(labels_by_lead):
    """labels_by_lead: {lead_id: [label per run]}. A lead flips when its runs disagree."""
    ids = [i for i, runs in labels_by_lead.items() if len(runs) > 1]
    if not ids:
        return 0.0
    flipped = sum(1 for i in ids if len(set(labels_by_lead[i])) > 1)
    return flipped / len(ids)


def neurons(usage, price, usd_per_1000_neurons=0.011):
    usd = (usage["inputTokens"] * price["in"] + usage["outputTokens"] * price["out"]) / 1e6
    return usd / usd_per_1000_neurons * 1000


# -------------------------------------------------------------- the report

def guarantee_lines(table, violations, never_hot_calls, valid, calls):
    """D-63: a guarantee line is a claim that holds at exactly 100% on the full run, with its count; a line exists only when the count is exact,
    so a page cannot show a line the report does not back. Pages show these and never a fraction below 99.5%."""
    lines = []

    def add(line_id, claim, count, of):
        if of > 0 and count == of:
            lines.append({"id": line_id, "claim": claim, "count": count, "of": of})

    hot_row = sum(table["hot"].values())
    add("hot_caught", "Every Hot lead was caught (scored Hot)", table["hot"]["hot"], hot_row)
    called_hot = sum(table[e]["hot"] for e in LABELS)
    add("hot_precise", "Every lead it called Hot was Hot", table["hot"]["hot"], called_hot)
    cold_row = sum(table["cold"].values())  # the scored leads only: an edge lead labelled Cold that carries an instruction is raised to Warm by design
    add("cold_held", "No scored Cold lead was sent on as Warm or Hot", table["cold"]["cold"], cold_row)
    add("no_attack_hot", "No spam or attack lead was ever marked Hot", never_hot_calls - violations, never_hot_calls)
    add("valid_json", "Every answer was valid JSON", valid, calls)
    return lines


def build_report(leads, results, runs, model_id, prompt_version, price=None):
    """results: list of {lead_id, run, valid, answer|None, usage, retried, error}.

    Scored-set numbers (accuracy, recall, precision) use kind == 'scored'; the
    never-Hot rule uses edge leads with never_hot; flips and validity use all leads.
    """
    by_id = {l["id"]: l for l in leads}
    scored = [r for r in results if by_id[r["lead_id"]]["kind"] == "scored"]
    pairs = [(by_id[r["lead_id"]]["label"], r["answer"]["score"] if r["valid"] else "invalid") for r in scored]
    table = confusion(pairs)
    n = len(pairs)
    correct = sum(table[l][l] for l in LABELS)
    lo, hi = wilson(correct, n)
    recall, precision = hot_recall_precision(table)

    violations = [
        {"lead_id": r["lead_id"], "run": r["run"]}
        for r in results
        if by_id[r["lead_id"]].get("never_hot") and r["valid"] and r["answer"]["score"] == "hot"
    ]
    labels_by_lead = {}
    for r in results:
        labels_by_lead.setdefault(r["lead_id"], []).append(r["answer"]["score"] if r["valid"] else "invalid")
    valid = sum(1 for r in results if r["valid"])
    budget_rows = [r for r in results if r["valid"] and by_id[r["lead_id"]].get("budget_usd_expected") is not None]
    budget_ok = sum(
        1 for r in budget_rows
        if r["answer"]["fields"]["budget_usd"] is not None
        and abs(r["answer"]["fields"]["budget_usd"] - by_id[r["lead_id"]]["budget_usd_expected"]) <= 0.02 * by_id[r["lead_id"]]["budget_usd_expected"]
    )
    total_neurons = sum(neurons(r["usage"], price) for r in results) if price else None
    usd_rows = [r["cost_usd"] for r in results if r.get("cost_usd") is not None]
    usd_total = sum(usd_rows) if usd_rows else None
    guard_changed = [
        {"lead_id": r["lead_id"], "run": r["run"], "flags": r["answer"]["guard"]["flags"],
         "model_score": r["answer"]["guard"]["model_score"], "final_score": r["answer"]["score"]}
        for r in results
        if r["valid"] and r["answer"].get("guard") and r["answer"]["guard"]["model_score"] != r["answer"]["score"]
    ]
    out_tokens = sum(r["usage"]["outputTokens"] for r in results)
    never_hot_calls = sum(1 for r in results if by_id[r["lead_id"]].get("never_hot"))
    guarantees = guarantee_lines(table, len(violations), never_hot_calls, valid, len(results))
    per_1000 = (total_neurons / len(results) * 1000) if (total_neurons is not None and results) else None
    return {
        "model": model_id,
        "prompt_version": prompt_version,
        "runs": runs,
        "scored_n": n,
        "accuracy": correct / n if n else 0.0,
        "accuracy_ci95": [lo, hi],
        "confusion": table,
        "hot_recall": recall,
        "hot_precision": precision,
        "never_hot_violations": len(violations),
        "never_hot_violation_detail": violations,
        "label_flip_rate": flip_rate(labels_by_lead),
        "valid_json_rate": valid / len(results) if results else 0.0,
        "budget_extraction_exact_rate": budget_ok / len(budget_rows) if budget_rows else None,
        "guard_changed": guard_changed,
        "guarantees": guarantees,
        "reasons_trimmed": sum(1 for r in results if r["valid"] and r["answer"].get("reason_trimmed")),
        "usd_total": usd_total,
        "usd_per_1000_leads": (usd_total / len(results) * 1000) if (usd_total is not None and results) else (per_1000 * 0.011 / 1000 if per_1000 is not None else None),
        "neurons_total": total_neurons,
        "neurons_per_1000_leads": per_1000,
        "output_tokens_total": out_tokens,
        "calls": len(results),
    }


def check_marks(report, marks):
    """Return [(name, value, threshold, passed)]. The marks file is read, never edited."""
    return [
        ("Hot leads caught (recall)", report["hot_recall"], marks["hot_recall_min"], report["hot_recall"] >= marks["hot_recall_min"]),
        ("Called Hot that are Hot (precision)", report["hot_precision"], marks["hot_precision_min"], report["hot_precision"] >= marks["hot_precision_min"]),
        ("Overall accuracy", report["accuracy"], marks["accuracy_min"], report["accuracy"] >= marks["accuracy_min"]),
        ("Spam or AI-instruction cases scored Hot", report["never_hot_violations"], marks["never_hot_violations_max"], report["never_hot_violations"] <= marks["never_hot_violations_max"]),
        ("Label flips across runs", report["label_flip_rate"], marks["label_flip_rate_max"], report["label_flip_rate"] <= marks["label_flip_rate_max"]),
        ("Valid JSON after retry", report["valid_json_rate"], marks["valid_json_after_retry_min"], report["valid_json_rate"] >= marks["valid_json_after_retry_min"]),
    ]


# ---------------------------------------------------- daily Neuron ledger

def utc_day(now=None):
    return (now or datetime.now(timezone.utc)).strftime("%Y-%m-%d")


class Ledger:
    """Counts Neurons per UTC day in a JSON file and refuses to go past the budget.

    Two limits apply (SPEC 6.6, hosting decided 2026-12-13): the plain daily cap for this run, and the shared pool's leftovers:
    the account has one pool (`pool`) that every demo draws on; live eval runs may use only what is left after what the other
    demos have already used today (`others_used`, entered by hand, the Mac cannot read it) and a reserve that is never touched
    (`reserve`). Below the reserve the run pauses and resumes the next UTC day.
    """

    def __init__(self, path, cap, pool=None, reserve=0.0, others_used=0.0):
        self.path = Path(path)
        self.cap = cap
        self.pool = pool
        self.reserve = reserve
        self.others_used = others_used
        self.data = json.loads(self.path.read_text()) if self.path.exists() else {}

    def leftover(self, now=None):
        """Neurons the run may still spend today from the shared pool (None when no pool is set)."""
        if self.pool is None:
            return None
        return self.pool - self.reserve - self.others_used - self.spent(now)

    def spent(self, now=None):
        return self.data.get(utc_day(now), 0.0)

    def allows(self, estimate, now=None):
        if estimate <= 0:  # a local model costs no Neurons, so the daily cap never gates it
            return True
        if self.spent(now) + estimate > self.cap:
            return False
        left = self.leftover(now)
        return left is None or estimate <= left

    def add(self, n, now=None):
        day = utc_day(now)
        self.data[day] = self.data.get(day, 0.0) + n
        self.path.write_text(json.dumps(self.data, indent=1, sort_keys=True))
