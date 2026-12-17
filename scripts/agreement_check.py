#!/usr/bin/env python3
"""Agreement test (SPEC 6.8): 10 labelled leads through the real workflow give the score the eval run gives (at least 9 of 10).

  python3 scripts/agreement_check.py send --webhook URL --model-url URL --model NAME [--email-domain-suffix .com]
      scores 10 leads with the eval code (same prompt, same retry rules, same token limit) and posts the same 10 to the workflow;
      saves reports/procedures/agreement-sent.json
  python3 scripts/agreement_check.py compare --sheet-values reports/procedures/leads-sheet.json
      reads the Leads tab values (a JSON list of rows, header first, as the Sheets API returns them), matches rows by email, and
      writes reports/procedures/agreement.json with "passed" for run_scenarios.py to read.
WEBHOOK_SECRET must be set for send. Standard library only; made-up data.
"""
import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "eval"))
import lib  # noqa: E402
import run_eval  # noqa: E402

MIN_MATCHES = 9
PICK = {"hot": 4, "warm": 3, "cold": 3}


def pick_leads(leads):
    """The first scored leads by id: 4 Hot, 3 Warm, 3 Cold (10 in all, fixed so a rerun uses the same ones)."""
    out = []
    for label, n in PICK.items():
        pool = sorted((l for l in leads if l.get("kind") == "scored" and l.get("label") == label), key=lambda l: l["id"])
        out += pool[:n]
    return out


def make_payload(lead, run_id, domain_suffix=""):
    local, _, domain = lead["email"].strip().partition("@")
    if domain_suffix and domain.endswith(".example"):
        domain += domain_suffix
    return {"name": lead["name"], "email": f"{local}.{run_id}@{domain}", "company": lead["company"], "message": lead["message"], "source": "website form"}


def compare(sent, sheet_values):
    header, rows = sheet_values[0], sheet_values[1:]
    ei, si = header.index("email"), header.index("score")
    got = {r[ei].strip().lower(): (r[si] if len(r) > si else "") for r in rows if len(r) > ei}
    detail, matches = [], 0
    for s in sent["leads"]:
        w = got.get(s["email"].strip().lower())
        ok = w is not None and w == s["eval_score"]
        matches += ok
        detail.append({"lead_id": s["lead_id"], "eval_score": s["eval_score"], "workflow_score": w, "match": ok})
    n = len(sent["leads"])
    return {"passed": n == 10 and matches >= MIN_MATCHES, "matches": matches, "of": n, "need": MIN_MATCHES, "model": sent["model"], "prompt_version": sent["prompt_version"], "detail": detail}


def post(url, payload, secret):
    req = urllib.request.Request(url, data=json.dumps(payload).encode(), headers={"Content-Type": "application/json", "X-Webhook-Secret": secret}, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=300) as r:
            return r.status
    except urllib.error.HTTPError as e:
        return e.code


def cmd_send(a):
    secret = os.environ.get("WEBHOOK_SECRET") or sys.exit("set WEBHOOK_SECRET")
    leads = pick_leads(lib.load_leads())
    prompt = lib.load_prompt()
    model = run_eval.OpenAICompatible(a.model_url, a.model)
    run_id = uuid.uuid4().hex[:8]
    sent = {"model": a.model, "prompt_version": prompt["version"], "run_id": run_id, "leads": []}
    for lead in leads:
        row = run_eval.score_one(model, lead, prompt, {"in": 0, "out": 0})
        payload = make_payload(lead, run_id, a.email_domain_suffix)
        status = post(a.webhook, payload, secret)
        eval_score = row["answer"]["score"] if row.get("valid") and row.get("answer") else "needs_review"
        sent["leads"].append({"lead_id": lead["id"], "email": payload["email"], "intended": lead["label"], "eval_score": eval_score, "http": status})
        print(lead["id"], lead["label"], "eval:", eval_score, "http:", status)
    out = ROOT / "reports" / "procedures" / "agreement-sent.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(sent, indent=1))


def cmd_compare(a):
    sent = json.loads((ROOT / "reports" / "procedures" / "agreement-sent.json").read_text())
    res = compare(sent, json.loads(Path(a.sheet_values).read_text()))
    (ROOT / "reports" / "procedures" / "agreement.json").write_text(json.dumps(res, indent=1))
    print(f"{res['matches']} of {res['of']} match (need {res['need']}): {'PASSED' if res['passed'] else 'FAILED'}")
    for d in res["detail"]:
        if not d["match"]:
            print("  differs:", d)
    return 0 if res["passed"] else 1


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("send")
    s.add_argument("--webhook", required=True)
    s.add_argument("--model-url", required=True)
    s.add_argument("--model", required=True)
    s.add_argument("--email-domain-suffix", default="")
    c = sub.add_parser("compare")
    c.add_argument("--sheet-values", required=True)
    a = ap.parse_args()
    return cmd_send(a) if a.cmd == "send" else cmd_compare(a)


if __name__ == "__main__":
    sys.exit(main())
