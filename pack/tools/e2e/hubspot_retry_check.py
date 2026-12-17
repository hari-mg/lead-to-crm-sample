#!/usr/bin/env python3
"""Replay's HubSpot nodes on the REAL HubSpot node (needs Docker; calls no real service): a lead HubSpot refuses for good must not stop the loop.

    python3 pack/tools/e2e/hubspot_retry_check.py

Why it exists: e2e_check.py stands the HubSpot nodes in, so it cannot show that the real node (a) still makes its 3 tries when it also has an error output,
(b) hands its error to the error output as the text the "Replay failed again" node reads, and (c) lets the loop go on. This check counts the requests that arrive
at a stand-in api.hubapi.com (mock_hubspot.js, HTTPS, a self-signed certificate made here, certificate checks off inside the container, no network).
Rows: bad-find (refused when searched), bad-create (searched fine, refused when written), good. Expected: bad-find 3 searches, bad-create 1 search and 3
writes, good 1 and 1; two rows kept open with HubSpot's text in `error`, one row Replayed, the run succeeds. It also runs the OLD structure (no error output):
the first refused row aborts the run and the good row is never reached. Nothing here reaches a real HubSpot. Sample project, made-up data.
"""
from __future__ import annotations

import copy
import json
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import e2e_check as e2e  # noqa: E402

OUT = e2e.OUT
HS = ("Find contact", "Create contact", "Update contact")


def rows(domain):
    return [e2e.failed_row(f"{k}@{domain}", "open", e2e.core_for(f"{k}@{domain}"), e2e.STEPS_NOT_RUN) for k in ("bad-find", "bad-create", "good")]


def variant(wid, old_structure=False):
    wf = e2e.generic_variant("replay-failed-leads.json", wid, canned={"Read failed leads": rows("old.example" if old_structure else "x.example"), "Read Leads": []}, keep=set(HS))
    if old_structure:  # the structure before the fix: no error output on the HubSpot nodes
        for n in wf["nodes"]:
            if n["name"] in HS:
                n.pop("onError", None)
        for name in HS:
            wf["connections"][name]["main"] = wf["connections"][name]["main"][:1]
    return wf


def make_cert():
    subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", str(OUT / "key.pem"), "-out", str(OUT / "cert.pem"), "-subj", "/CN=api.hubapi.com", "-days", "2"],
                   check=True, capture_output=True)


def run(ids):
    (OUT / "creds-hubspot.json").write_text(json.dumps([{"id": "hubspot-service-key", "name": "HubSpot service key", "type": "hubspotAppToken", "data": {"appToken": "test-value-not-real"}}]))
    make_cert()
    cmd = ["docker", "run", "--rm", "--network", "none", "--add-host", "api.hubapi.com:127.0.0.1", "--sysctl", "net.ipv4.ip_unprivileged_port_start=0",
           "-e", "HUBSPOT_IDS=" + " ".join(ids), "-v", f"{HERE}:/e2e", "--entrypoint", "sh", e2e.IMAGE, "/e2e/hubspot_inner.sh"]
    r = subprocess.run(cmd, capture_output=True, text=True)
    for f in ("creds-hubspot.json", "key.pem"):
        (OUT / f).unlink(missing_ok=True)
    return r


def main():
    sc = {"h-new": variant("h-new"), "h-old": variant("h-old", old_structure=True)}
    OUT.mkdir(exist_ok=True)
    if "--no-run" not in sys.argv:
        for f in OUT.glob("*"):
            f.unlink()
        for wid, wf in sc.items():
            (OUT / f"wf-{wid}.json").write_text(json.dumps(wf, indent=1))
        print("built", len(sc), "test copies; running in a throwaway n8n ...", flush=True)
        r = run(list(sc))
        if r.returncode:
            print(r.stdout[-1500:], r.stderr[-1500:])
    c = e2e.Checks()
    # the mock's log holds both runs; the old structure's rows end in old.example so the two can be told apart
    reqs = [json.loads(l) for l in (OUT / "hubspot-requests.jsonl").read_text().splitlines() if l.strip()]
    count = lambda rs, who, search: sum(1 for r in rs if r["email"].startswith(who) and r["search"] is search)  # noqa: E731
    new_reqs, old_reqs = [r for r in reqs if r["email"].endswith("x.example")], [r for r in reqs if r["email"].endswith("old.example")]
    # (after a successful write the real node also reads the contact's profile back: GET /contacts/v1/contact/vid/4242/profile; that is not a test lead's request)
    other = [r for r in reqs if r not in new_reqs and r not in old_reqs and "/contact/vid/4242/profile" not in r["path"]]
    print(f"requests at the stand-in HubSpot: new structure {len(new_reqs)}, old structure {len(old_reqs)}, other {other}")
    c.ok(not other, f"no request outside the test leads reached the stand-in HubSpot: {other}")
    for who, s, w in (("bad-find", 3, 0), ("bad-create", 1, 3), ("good", 1, 1)):
        got_s, got_w = count(new_reqs, who, True), count(new_reqs, who, False)
        print(f"  new {who:11} searches {got_s} (want {s}), writes {got_w} (want {w})")
        c.ok(got_s == s and got_w == w, f"h-new: {who} made {got_s} searches and {got_w} writes at HubSpot, expected {s} and {w} (3 tries for a refused step, error output on)")
    ex = e2e.parse_exec("h-new")
    c.ok(ex.get("status") == "success", f"h-new: the run finishes without error (status {ex.get('status')})")
    fa = [o[0] for o in (e2e.outputs(ex, "Replay failed again") or []) if o]
    c.ok(sorted(f["failedEmail"] for f in fa) == ["bad-create@x.example", "bad-find@x.example"], f"h-new: the two refused rows are kept open (got {[f['failedEmail'] for f in fa]})")
    # What the real node hands to the error output is n8n's short message for the HTTP status ("Bad request - please check your parameters" for a 400), not HubSpot's
    # own sentence ("Email address ... is invalid"): the HubSpot node puts only error.message on the item. Measured here; the check pins it so a change in n8n shows.
    c.ok(all(f["error"].startswith("Replay 20") and f["error"].endswith("HubSpot still fails: Bad request - please check your parameters") for f in fa), f"h-new: each error column gets the new text from the real node ({[f['error'] for f in fa]})")
    c.ok(e2e.nruns(ex, "Mark still open") == 2 and e2e.nruns(ex, "Mark replayed") == 1, f"h-new: two rows stay open, one is Replayed (got {e2e.nruns(ex, 'Mark still open')} and {e2e.nruns(ex, 'Mark replayed')})")
    mr = e2e.outputs(ex, "Mark replayed")
    c.ok(bool(mr) and "good@x.example" in json.dumps(mr), "h-new: the Replayed row is the good one")
    # old structure
    ex = e2e.parse_exec("h-old")
    print(f"  old: status {ex.get('status')}, Mark replayed ran: {e2e.ran(ex, 'Mark replayed')}, searches for good: {count(old_reqs, 'good', True)}")
    c.ok(ex.get("status") == "error" and not e2e.ran(ex, "Mark replayed") and count(old_reqs, "good", True) == 0, "h-old (control): without the error output the first refused row aborts the run and the good row is never reached")
    print(f"{c.n - len(c.fails)} of {c.n} checks held")
    return 1 if c.fails else 0


if __name__ == "__main__":
    sys.exit(main())
