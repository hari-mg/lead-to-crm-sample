#!/usr/bin/env python3
"""Retry-count check for the Google Sheets nodes of Lead intake, on the REAL Google Sheets node (needs Docker; calls no real service).

    python3 pack/tools/e2e/sheets_retry_check.py

Why it exists: n8n's "Retry On Fail" does not fire for a Google Sheets node that also uses "Continue (using error output)", because the
Sheets node hands its error back on the item instead of throwing (n8n 3.5.6: workflow-execute reads data[0][0].json.error, the Sheets router
sets item.error). Such a node makes ONE attempt. The pack therefore loops each of those nodes itself (error output -> "<name>: try again?" ->
"<name>: wait" -> the same node). This check counts the requests that arrive at a stand-in Google server, so the number is measured, not assumed.

How: a throwaway n8n (docker run --rm, no network). The names sheets.googleapis.com and oauth2.googleapis.com point at 127.0.0.1, where
mock_sheets.js (HTTPS, a self-signed certificate made here, certificate checks off inside the container) answers and logs each request. The real
lead-intake.json runs with every service node stood in EXCEPT the Google Sheets nodes. Each Sheets node of each scenario gets its own spreadsheet id, so the
server can tell them apart: "fail-..." answers 503 to everything, "flaky-..." fails its first two attempts, "ok-..." works. Attempts = the
number of metadata requests (the first call every Sheets operation makes) that reached that id.

It also runs the OLD structure (Retry On Fail ticked, error output straight to the error branch) and expects ONE attempt, which shows the
harness sees what the audit saw. Nothing here reaches a real Google service. Sample project, made-up data.
"""
from __future__ import annotations

import copy
import json
import re
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent))
import e2e_check as e2e  # noqa: E402
import build_pack  # noqa: E402

OUT = e2e.OUT
TEST = "test-value-not-real"
SHEETS_NODES = ["Add spam row", "Add to sheet", "Mark alert failed", "Mark email failed", "Finish row", "Write failed lead"]
TRIES = build_pack.SHEETS_TRIES


def slug(name):
    return re.sub(r"[^a-z0-9]+", "_", name.lower()).strip("_")


def variant(wid, payload, modes, fail=None, old_structure=None):
    """modes: Sheets node name -> 'fail' | 'flaky' (every other Sheets node is 'ok'). old_structure: a Sheets node to put back into the structure before the fix."""
    wf = e2e.intake_variant(wid, payload, fail=fail, keep=set(SHEETS_NODES))
    for n in wf["nodes"]:
        if e2e.short(n) == "googleSheets":
            n["parameters"]["documentId"] = {"__rl": True, "value": f"{modes.get(n['name'], 'ok')}-{wid}-{slug(n['name'])}", "mode": "id"}
    if old_structure:
        n = next(x for x in wf["nodes"] if x["name"] == old_structure)
        n.update(retryOnFail=True, maxTries=3, waitBetweenTries=2000)
        gate = old_structure + ": try again?"
        # the old wiring: the error output went straight to the error branch (for Write failed lead, which is inside the branch, to the Slack post)
        wf["connections"][old_structure]["main"][1] = [{"node": "Post to lead-alerts" if old_structure == "Write failed lead" else "Error branch", "type": "main", "index": 0}]
        wf["nodes"] = [x for x in wf["nodes"] if x["name"] not in (gate, old_structure + ": wait")]
        wf["connections"].pop(gate, None)
        wf["connections"].pop(old_structure + ": wait", None)
    return wf


def scenarios():
    lead = e2e.lead
    s = {}
    s["s-ok"] = (variant("s-ok", lead("hot-new"), {}), {})
    s["s-spamrow"] = (variant("s-spamrow", lead("spam"), {"Add spam row": "fail"}), {"Add spam row": TRIES})
    s["s-add"] = (variant("s-add", lead("hot-new"), {"Add to sheet": "fail"}), {"Add to sheet": TRIES})
    s["s-markalert"] = (variant("s-markalert", lead("hot-new"), {"Mark alert failed": "fail"}, fail={"Alert team": "Slack 500 (stand-in)"}), {"Mark alert failed": TRIES})
    s["s-markemail"] = (variant("s-markemail", lead("hot-new"), {"Mark email failed": "fail"}, fail={"Email lead": "SMTP refused (stand-in)"}), {"Mark email failed": TRIES})
    s["s-finish"] = (variant("s-finish", lead("hot-new"), {"Finish row": "fail"}), {"Finish row": TRIES})
    s["s-write"] = (variant("s-write", lead("hot-new"), {"Write failed lead": "fail"}, fail={"Find contact": "HubSpot 401 (stand-in)"}), {"Write failed lead": TRIES})
    s["s-add-flaky"] = (variant("s-add-flaky", lead("hot-new"), {"Add to sheet": "flaky"}), {"Add to sheet": TRIES})
    s["s-finish-flaky"] = (variant("s-finish-flaky", lead("hot-new"), {"Finish row": "flaky"}), {"Finish row": TRIES})
    s["s-write-flaky"] = (variant("s-write-flaky", lead("hot-new"), {"Write failed lead": "flaky"}, fail={"Find contact": "HubSpot 401 (stand-in)"}), {"Write failed lead": TRIES})
    # Replay's Sheets nodes have no error output: a failure stops the run, and n8n's own Retry On Fail does see it (the node throws). Measured here too.
    rep = e2e.generic_variant("replay-failed-leads.json", "s-replay-read", keep={"Read failed leads"})
    for n in rep["nodes"]:
        if e2e.short(n) == "googleSheets":
            n["parameters"]["documentId"] = {"__rl": True, "value": "fail-s-replay-read-read_failed_leads", "mode": "id"}
    s["s-replay-read"] = (rep, {"Read failed leads": TRIES})
    s["s-old-add"] = (variant("s-old-add", lead("hot-new"), {"Add to sheet": "fail"}, old_structure="Add to sheet"), {"Add to sheet": 1})
    s["s-old-write"] = (variant("s-old-write", lead("hot-new"), {"Write failed lead": "fail"}, fail={"Find contact": "HubSpot 401 (stand-in)"}, old_structure="Write failed lead"), {"Write failed lead": 1})
    return s


def make_cert():
    subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", str(OUT / "key.pem"), "-out", str(OUT / "cert.pem"), "-subj", "/CN=sheets.googleapis.com", "-days", "2"],
                   check=True, capture_output=True)


def run(ids):
    creds = [{"id": "google-sheets", "name": "Google Sheets", "type": "googleSheetsOAuth2Api",
              "data": {"clientId": TEST, "clientSecret": TEST, "oauthTokenData": {"access_token": TEST, "refresh_token": TEST, "token_type": "Bearer", "expires_at": 4102444800}}}]
    (OUT / "creds-sheets.json").write_text(json.dumps(creds))
    (OUT / "cols.json").write_text(json.dumps({"leads": build_pack.LEADS_COLS, "failed": build_pack.FAILED_COLS}))
    make_cert()
    cmd = ["docker", "run", "--rm", "--network", "none", "--add-host", "sheets.googleapis.com:127.0.0.1", "--add-host", "oauth2.googleapis.com:127.0.0.1",
           "--sysctl", "net.ipv4.ip_unprivileged_port_start=0", "-e", "SHEETS_IDS=" + " ".join(ids), "-v", f"{HERE}:/e2e", "--entrypoint", "sh", e2e.IMAGE, "/e2e/sheets_inner.sh"]
    r = subprocess.run(cmd, capture_output=True, text=True)
    for f in ("creds-sheets.json", "key.pem"):
        (OUT / f).unlink(missing_ok=True)
    return r


def attempts(requests, mode_slug_ids):
    return {name: sum(1 for r in requests if r["id"] == doc and r["meta"]) for name, doc in mode_slug_ids.items()}


def main():
    sc = scenarios()
    OUT.mkdir(exist_ok=True)
    for f in OUT.glob("*"):
        f.unlink()
    if "--no-run" not in sys.argv:
        for wid, (wf, _) in sc.items():
            (OUT / f"wf-{wid}.json").write_text(json.dumps(wf, indent=1))
        print("built", len(sc), "test copies; running in a throwaway n8n ...", flush=True)
        r = run(list(sc))
        if r.returncode:
            print(r.stdout[-1500:], r.stderr[-1500:])
    reqs = [json.loads(l) for l in (OUT / "sheets-requests.jsonl").read_text().splitlines() if l.strip()]
    c = e2e.Checks()
    print(f"{'scenario':16} " + " ".join(f"{n[:11]:>11}" for n in SHEETS_NODES) + "   run  (s-replay-read: the count is for Read failed leads)")
    for wid, (wf, want) in sc.items():
        ex = e2e.parse_exec(wid)
        docs = {n["name"]: n["parameters"]["documentId"]["value"] for n in wf["nodes"] if e2e.short(n) == "googleSheets"}
        got = attempts(reqs, docs)
        print(f"{wid:16} " + " ".join(f"{got.get(n, 0):>11}" for n in SHEETS_NODES) + f"   {ex.get('status')}" + (f"   Read failed leads: {got['Read failed leads']}" if wid == "s-replay-read" else ""))
        for node, n_want in want.items():
            c.ok(got[node] == n_want, f"{wid}: {node} was attempted {got[node]} times at the Google server, expected {n_want}")
        # a node that is not under test works first time, every time
        for node, n in got.items():
            if node not in want and docs[node].startswith("ok-"):
                c.ok(n in (0, 1) and (n == 0) == (not e2e.ran(ex, node)), f"{wid}: {node} (working) made {n} attempts")
        if wid.startswith("s-old"):
            continue  # controls: only the attempt count matters
        if wid == "s-replay-read":
            c.ok(ex["status"] == "error" and e2e.nruns(ex, "Read failed leads") == 1, f"{wid}: the run stops at the failed read (n8n retried inside the one run of the node)")
            continue
        if wid.endswith("flaky"):
            c.ok(e2e.nruns(ex, next(iter(want))) == 3, f"{wid}: the node ran {e2e.nruns(ex, next(iter(want)))} times in n8n (3 expected)")
        if wid in ("s-ok", "s-add-flaky", "s-finish-flaky"):
            c.ok(ex["status"] == "success" and e2e.ran(ex, "Respond saved") and not e2e.ran(ex, "Error branch"), f"{wid}: the run succeeded after the retries")
        elif wid == "s-write-flaky":
            c.ok(e2e.ran(ex, "Respond held") and not e2e.ran(ex, "Respond not saved"), f"{wid}: the third try wrote the failed lead, so the caller hears 'held'")
        elif wid == "s-write":
            c.ok(e2e.ran(ex, "Respond not saved") and ex["status"] == "error", f"{wid}: when the last line of defence fails the caller hears 'not_saved' and the run ends in error")
        else:
            c.ok(e2e.ran(ex, "Error branch") and ex["status"] == "error", f"{wid}: the item reached the error branch after the last try and the run ended in error")
        if wid in ("s-add", "s-finish", "s-markalert", "s-markemail", "s-spamrow"):
            c.ok(e2e.ran(ex, "Error branch") and e2e.ran(ex, "Write failed lead"), f"{wid}: after the last try the error branch ran and wrote the failed lead")
            eb = e2e.outputs(ex, "Error branch")[0][0]
            print(f"   error text recorded for {wid}: {eb['row']['error']!r}")
    print(f"{c.n - len(c.fails)} of {c.n} checks held")
    return 1 if c.fails else 0


if __name__ == "__main__":
    sys.exit(main())
