#!/usr/bin/env python3
"""Sends the clean, named leads the video's screenshots need to the local test n8n (real HubSpot, Slack and Sheet test accounts; made-up data).

    WEBHOOK_SECRET=... python3 video/seed_state.py main      Aroha (Hot), Callum (Warm), Luc (Cold), Aroha again in capitals (duplicate), the SEO spam lead
    WEBHOOK_SECRET=... python3 video/seed_state.py failed    Oliver and Marek, to be sent while HubSpot is broken on purpose (apply_instance.py --break-hubspot)

Uses leads from eval/leads.jsonl with their own addresses plus the ending ".com" (HubSpot refuses ".example"), no per-run hash, so the sheet and HubSpot show plain names.
Prints only the lead name, the HTTP status and n8n's short answer; never the secret. Sample project, made-up data."""
import json
import os
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import run_scenarios as rs  # noqa: E402

SETS = {"main": [("S001", None), ("S081", None), ("S002", None), ("S001", "upper"), ("E007", None)], "failed": [("S041", None), ("S058", None)]}


def main(which):
    secret = os.environ.get("WEBHOOK_SECRET") or sys.exit("set WEBHOOK_SECRET")
    leads = {json.loads(l)["id"]: json.loads(l) for l in open(ROOT / "eval" / "leads.jsonl")}
    for lid, how in SETS[which]:
        src = leads[lid]
        email = src["email"].strip() + (".com" if src["email"].endswith(".example") else "")
        if how == "upper":
            email = email.upper()
        payload = {"name": src["name"], "email": email, "company": src["company"], "message": src["message"], "source": "website form"}
        status, body = rs.post("http://localhost:5678/webhook/lead-intake", payload, secret)
        print(lid, src["name"], "->", status, body[:90])
        time.sleep(1)


if __name__ == "__main__":
    main(sys.argv[1])
