#!/usr/bin/env python3
"""Scenario script (SPEC 6.8): sends the scenarios in scenarios/scenarios.json to the production webhook of the
ACTIVE Lead intake workflow and checks what each must show. Ships to clients.

    WEBHOOK_SECRET=... python3 scripts/run_scenarios.py --webhook https://YOUR-N8N/webhook/lead-intake \
        [--mailpit http://localhost:8025] [--only new-hot,spam] [--out reports/scenario-run.json]

A scenario is "passed" only when every expectation was checked and held. An expectation that needs a service this run
is not set up to read (HubSpot, the sheet, Slack) leaves the scenario "not_run", never "passed". Standard library only;
sample project, made-up data.
"""
from __future__ import annotations

import argparse
import concurrent.futures
import json
import os
import socket
import sys
import time
import urllib.error
import urllib.request
import uuid
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PROBE_KEYS = ("hubspot", "sheet", "slack", "mailpit", "failed_leads", "errors_workflow_alert")


class Probes:
    """What the script can read back. Override a method to wire a service in; None means 'not set up here'."""

    def __init__(self, mailpit_url=None):
        self.mailpit_url = mailpit_url

    def mailpit_messages(self, to_email):
        if not self.mailpit_url:
            return None
        url = f"{self.mailpit_url.rstrip('/')}/api/v1/search?query=" + urllib.request.quote(f"to:{to_email}")
        with urllib.request.urlopen(url, timeout=10) as r:
            return int(json.load(r).get("messages_count", 0))

    def hubspot_contacts(self, email):
        return None

    def sheet_rows(self, email):
        return None

    def slack_alerts(self, since, owner=None):
        return None


def resolve_lead(spec, leads, run_id, domain_suffix=""):
    """Pick the first lead in the labelled set matching from_set, give it an email unique to this run."""
    want = spec["from_set"]
    pool = sorted((l for l in leads if all(
        (k == "country" and l.get("country_expected") == v) or (k != "country" and l.get(k) == v) for k, v in want.items())), key=lambda l: l["id"])
    if not pool:
        raise LookupError(f"no lead in eval/leads.jsonl matches {want}")
    src = pool[0]
    local, _, domain = src["email"].strip().partition("@")
    if domain_suffix and domain.endswith(".example"):
        domain += domain_suffix  # HubSpot refuses the reserved .example ending, so a real HubSpot run needs ".com" here
    payload = {"name": src["name"], "email": f"{local}.{run_id}@{domain}", "company": src["company"], "message": src["message"], "source": "website form"}
    for k in spec.get("drop", []):
        payload.pop(k, None)
    return payload


POST_TIMEOUT_SECONDS = 60


def post(url, payload, secret, secret_header="X-Webhook-Secret"):
    """(status, body). A call that gets no answer (a timeout, a refused connection) returns (None, a short reason): the scenario then fails
    and the run goes on, instead of the script ending in a traceback."""
    req = urllib.request.Request(url, data=json.dumps(payload).encode(), headers={"Content-Type": "application/json", secret_header: secret}, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=POST_TIMEOUT_SECONDS) as r:
            return r.status, r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        try:
            return e.code, e.read().decode("utf-8", "replace")
        finally:
            e.close()
    except (TimeoutError, socket.timeout):
        return None, f"no answer within {POST_TIMEOUT_SECONDS} seconds (timeout)"
    except urllib.error.URLError as e:
        reason = e.reason
        return None, "timeout" if isinstance(reason, (TimeoutError, socket.timeout)) else f"could not reach the webhook: {reason}"
    except OSError as e:  # a connection reset in the middle of the answer
        return None, f"connection problem: {e}"


def run_scenario(scn, ctx):
    """ctx: webhook, secret, leads, probes, run_id, results (earlier scenario statuses), allow_setup (bool)."""
    out = {"id": scn["id"], "title": scn["title"], "status": None, "checked": [], "unchecked": [], "failures": []}
    dep = scn.get("depends_on")
    if dep and ctx["results"].get(dep) != "passed":
        out.update(status="not_run", unchecked=[f"needs {dep} to have passed first"])
        return out
    if scn.get("setup") and not ctx.get("allow_setup"):
        out.update(status="not_run", unchecked=[f"setup step not automated here: {scn['setup']}"])
        return out
    expect = scn["expect"]
    payload = resolve_lead(scn["lead"], ctx["leads"], ctx["run_id"], ctx.get("domain_suffix", "")) if scn.get("lead") else None
    status, body = None, ""
    if payload is not None:
        send = scn.get("send", {})
        secret = send.get("secret", ctx["secret"])
        times = send.get("times", 1)
        if times > 1:
            with concurrent.futures.ThreadPoolExecutor(times) as ex:
                resp = list(ex.map(lambda _: post(ctx["webhook"], payload, secret), range(times)))
            status, body = resp[0]
            bad = [s for s, _ in resp if s not in expect.get("http_status", [200, 201, 202])]
            if bad:
                out["failures"].append(f"a simultaneous submit answered {['no answer' if s is None else s for s in bad]}")
            for s_, b_ in resp:
                if s_ is None:
                    out["failures"].append(f"timeout or network failure: {b_}")
                    break
        else:
            status, body = post(ctx["webhook"], payload, secret)
            if status is None:
                out["failures"].append(f"timeout or network failure: {body}")
        if scn.get("then", {}).get("same_email") == "uppercase":
            payload2 = dict(payload, email=payload["email"].upper())
            post(ctx["webhook"], payload2, secret)
    if "http_status" in expect:
        (out["checked"] if status is not None else out["unchecked"]).append("http_status")
        if status is not None and status not in expect["http_status"]:
            out["failures"].append(f"HTTP {status}, expected one of {expect['http_status']}")
    for needle in expect.get("body_has", []):
        if payload is not None and status is None:
            break  # no answer came back: the failure is already recorded
        out["checked"].append(f"body mentions {needle}")
        if needle not in body:
            out["failures"].append(f"answer does not mention {needle!r}")
    probes, email = ctx["probes"], (payload or {}).get("email")
    wait = scn.get("wait_minutes")
    if wait and ctx.get("allow_setup"):
        time.sleep(wait * 60)
    for key in PROBE_KEYS:
        if key not in expect:
            continue
        want = expect[key]
        if key == "mailpit" and isinstance(want, dict):
            got = probes.mailpit_messages(email) if email else None
            if got is None:
                out["unchecked"].append("mailpit")
            else:
                out["checked"].append("mailpit")
                if got != want["messages"]:
                    out["failures"].append(f"mailpit has {got} messages, expected {want['messages']}")
        elif key == "hubspot" and "contacts" in (want if isinstance(want, dict) else {}):
            got = probes.hubspot_contacts(email)
            if got is None:
                out["unchecked"].append("hubspot")
            else:
                out["checked"].append("hubspot")
                if got != want["contacts"]:
                    out["failures"].append(f"HubSpot has {got} contacts for this email, expected {want['contacts']}")
        elif key == "sheet" and "rows" in (want if isinstance(want, dict) else {}):
            got = probes.sheet_rows(email)
            if got is None:
                out["unchecked"].append("sheet")
            else:
                out["checked"].append("sheet")
                if got != want["rows"]:
                    out["failures"].append(f"sheet has {got} rows for this email, expected {want['rows']}")
        elif key == "slack":
            got = probes.slack_alerts(ctx["started"])
            if got is None:
                out["unchecked"].append("slack")
            else:
                out["checked"].append("slack")
                if "alerts" in want and got != want["alerts"]:
                    out["failures"].append(f"Slack got {got} alerts, expected {want['alerts']}")
        else:
            out["unchecked"].append(key)
    if out["failures"]:
        out["status"] = "failed"
    elif out["unchecked"] or not out["checked"]:
        out["status"] = "not_run"
    else:
        out["status"] = "passed"
    return out


def run_procedure(proc, root=ROOT):
    path = root / proc["result_file"]
    if not path.exists():
        return {"id": proc["id"], "title": proc["title"], "status": "not_run", "checked": [], "unchecked": [f"{proc['result_file']} does not exist"], "failures": []}
    ok = json.loads(path.read_text()).get("passed") is True
    return {"id": proc["id"], "title": proc["title"], "status": "passed" if ok else "failed", "checked": ["result file"], "unchecked": [], "failures": [] if ok else ["result file says it did not pass"]}


def run_all(scenarios_doc, ctx, only=None, root=ROOT):
    rows = []
    for scn in scenarios_doc["scenarios"]:
        if only and scn["id"] not in only:
            continue
        row = run_scenario(scn, ctx)
        ctx["results"][scn["id"]] = row["status"]
        rows.append(row)
    for proc in scenarios_doc.get("procedures", []):
        if not only or proc["id"] in only:
            rows.append(run_procedure(proc, root))
    return rows


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--webhook", required=True)
    ap.add_argument("--secret-env", default="WEBHOOK_SECRET")
    ap.add_argument("--mailpit")
    ap.add_argument("--only")
    ap.add_argument("--out", default=str(ROOT / "reports" / "scenario-run.json"))
    ap.add_argument("--email-domain-suffix", default="", help="added after a .example email domain, e.g. .com: a real HubSpot refuses addresses ending in .example")
    ap.add_argument("--allow-setup", action="store_true", help="also run scenarios that need the AI endpoint or HubSpot token broken on purpose (you do that step)")
    args = ap.parse_args(argv)
    secret = os.environ.get(args.secret_env)
    if not secret:
        sys.exit(f"set {args.secret_env} to the webhook secret")
    doc = json.loads((ROOT / "scenarios" / "scenarios.json").read_text())
    leads = [json.loads(l) for l in (ROOT / "eval" / "leads.jsonl").read_text(encoding="utf-8").splitlines() if l.strip()]
    ctx = {"webhook": args.webhook, "secret": secret, "leads": leads, "probes": Probes(args.mailpit), "run_id": uuid.uuid4().hex[:8],
           "results": {}, "allow_setup": args.allow_setup, "domain_suffix": args.email_domain_suffix, "started": datetime.now(timezone.utc).isoformat()}
    rows = run_all(doc, ctx, set(args.only.split(",")) if args.only else None)
    report = {"generated_at": ctx["started"], "webhook_host": args.webhook.split("/")[2], "scenarios": rows}
    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    Path(args.out).write_text(json.dumps(report, indent=1))
    for r in rows:
        print(f"{r['status']:8} {r['id']:24} {'; '.join(r['failures'] or r['unchecked'])}")
    return 1 if any(r["status"] == "failed" for r in rows) else 0


if __name__ == "__main__":
    sys.exit(main())
