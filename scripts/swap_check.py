#!/usr/bin/env python3
"""Swap test (SPEC 6.8, basics row S): the same 10 leads go through the real workflow twice, once with the AI node pointed at local
Ollama and once at Workers AI, changing only the three model settings (address, model name, key) plus the reasoning setting the
Workers AI model takes. Each run must give the score the eval code gives for the same model (at least 9 of 10).

  python3 scripts/swap_check.py send --tag ollama|workers-ai --webhook URL --model-url URL --model NAME [--key-env VAR]
        [--email-domain-suffix .com]
      scores the 10 leads with the eval code (same prompt, token limit and reasoning setting as the workflow) and posts the same 10;
      saves reports/procedures/swap-<tag>-sent.json
  python3 scripts/swap_check.py compare --tag TAG --sheet-values FILE
      reads the Leads tab values (JSON rows, header first) and saves reports/procedures/swap-<tag>.json
  python3 scripts/swap_check.py combine
      writes reports/procedures/swap.json (the file run_scenarios.py reads) from the two compared runs.
WEBHOOK_SECRET must be set for send; the model key (if any) is read from the environment variable named by --key-env, never printed.
Standard library only; made-up data.
"""
import argparse
import json
import os
import sys
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "eval"))
sys.path.insert(0, str(ROOT / "scripts"))
import lib  # noqa: E402
import run_eval  # noqa: E402
import agreement_check as ac  # noqa: E402

TAGS = ("ollama", "workers-ai")
ONLY_CHANGED = ["aiUrl", "aiModel", "aiReasoningEffort", "the AI endpoint key credential"]
PROC = ROOT / "reports" / "procedures"


def compare_tag(sent, sheet_values):
    res = ac.compare(sent, sheet_values)
    res["tag"] = sent["tag"]
    res["lead_ids"] = [s["lead_id"] for s in sent["leads"]]
    res["intended"] = {s["lead_id"]: s.get("intended") for s in sent["leads"]}
    return res


def combine(runs):
    by = {r["tag"]: r for r in runs}
    have = sorted(by)
    ids = {tuple(r["lead_ids"]) for r in runs}
    both = have == sorted(TAGS)
    same = len(ids) == 1
    passed = both and same and all(r["passed"] for r in runs)
    return {
        "passed": passed,
        "runs": have,
        "lead_ids": list(next(iter(ids))) if same and ids else [],
        "same_leads": same,
        "need": ac.MIN_MATCHES,
        "only_changed": ONLY_CHANGED,
        "per_run": {t: {"model": by[t]["model"], "matches": by[t]["matches"], "of": by[t]["of"], "prompt_version": by[t]["prompt_version"], "detail": by[t]["detail"]} for t in have},
    }


def cmd_send(a):
    secret = os.environ.get("WEBHOOK_SECRET") or sys.exit("set WEBHOOK_SECRET")
    key = None
    if a.key_env:
        key = os.environ.get(a.key_env) or sys.exit(f"set {a.key_env}")
    leads = ac.pick_leads(lib.load_leads())
    prompt = lib.load_prompt()
    model = run_eval.OpenAICompatible(a.model_url, a.model, key, reasoning_effort=run_eval.effort_for(a.model))
    run_id = uuid.uuid4().hex[:8]
    sent = {"tag": a.tag, "model": a.model, "prompt_version": prompt["version"], "run_id": run_id, "reasoning_effort": model.reasoning_effort, "leads": []}
    for lead in leads:
        row = run_eval.score_one(model, lead, prompt, {"in": 0, "out": 0})
        payload = ac.make_payload(lead, run_id, a.email_domain_suffix)
        status = ac.post(a.webhook, payload, secret)
        eval_score = row["answer"]["score"] if row.get("valid") and row.get("answer") else "needs_review"
        sent["leads"].append({"lead_id": lead["id"], "email": payload["email"], "intended": lead["label"], "eval_score": eval_score, "http": status})
        print(lead["id"], lead["label"], "eval:", eval_score, "http:", status)
    PROC.mkdir(parents=True, exist_ok=True)
    (PROC / f"swap-{a.tag}-sent.json").write_text(json.dumps(sent, indent=1))


def cmd_compare(a):
    sent = json.loads((PROC / f"swap-{a.tag}-sent.json").read_text())
    res = compare_tag(sent, json.loads(Path(a.sheet_values).read_text()))
    (PROC / f"swap-{a.tag}.json").write_text(json.dumps(res, indent=1))
    print(f"{a.tag}: {res['matches']} of {res['of']} match (need {res['need']}): {'PASSED' if res['passed'] else 'FAILED'}")
    for d in res["detail"]:
        if not d["match"]:
            print("  differs:", d)
    return 0 if res["passed"] else 1


def cmd_combine(a):
    runs = [json.loads((PROC / f"swap-{t}.json").read_text()) for t in TAGS if (PROC / f"swap-{t}.json").exists()]
    res = combine(runs)
    (PROC / "swap.json").write_text(json.dumps(res, indent=1))
    print("swap:", "PASSED" if res["passed"] else "FAILED", res["runs"])
    return 0 if res["passed"] else 1


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("send")
    s.add_argument("--tag", required=True, choices=TAGS)
    s.add_argument("--webhook", required=True)
    s.add_argument("--model-url", required=True)
    s.add_argument("--model", required=True)
    s.add_argument("--key-env")
    s.add_argument("--email-domain-suffix", default="")
    c = sub.add_parser("compare")
    c.add_argument("--tag", required=True, choices=TAGS)
    c.add_argument("--sheet-values", required=True)
    sub.add_parser("combine")
    a = ap.parse_args()
    return {"send": cmd_send, "compare": cmd_compare, "combine": cmd_combine}[a.cmd](a)


if __name__ == "__main__":
    sys.exit(main())
