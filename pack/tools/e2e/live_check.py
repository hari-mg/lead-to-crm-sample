#!/usr/bin/env python3
"""A real n8n (throwaway, no network, made-up credentials) with the real lead-intake.json published: the webhook, its header auth,
the 400 answer, the AI request to a mock endpoint, and the first real service nodes failing at the network into the error branch.

    python3 pack/tools/e2e/live_check.py
    python3 pack/tools/e2e/live_check.py --query-secret    (the guide's second webhook case: secret in the address, "Check secret" step)

What it shows: header auth refuses a missing or wrong secret; bad fields get a 400 with plain messages; a good lead runs through
the real HubSpot node (which can only fail here, there being no network) into the error branch, the real Sheets node retries 3 times and fails, the caller gets 500 status not_saved, and the run ends in Stop And Error.
Nothing reaches HubSpot, Sheets or Slack. Sample project, made-up data.
"""
import json
import os
import re
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE / "out"
OUT.mkdir(exist_ok=True)
TEST = "test-value-not-real"
creds = [
    {"id": "lead-webhook-secret", "name": "Lead webhook secret", "type": "httpHeaderAuth", "data": {"name": "X-Webhook-Secret", "value": TEST}},
    {"id": "ai-endpoint-key", "name": "AI endpoint key", "type": "httpHeaderAuth", "data": {"name": "Authorization", "value": "Bearer " + TEST}},
    {"id": "hubspot-service-key", "name": "HubSpot service key", "type": "hubspotAppToken", "data": {"appToken": TEST}},
    {"id": "slack-bot", "name": "Slack bot", "type": "slackApi", "data": {"accessToken": TEST, "signatureSecret": TEST}},
    {"id": "mailpit-smtp", "name": "Mailpit SMTP", "type": "smtp", "data": {"host": "smtp.invalid", "port": 1025, "secure": False, "user": "", "password": ""}},
    {"id": "google-sheets", "name": "Google Sheets", "type": "googleSheetsOAuth2Api",
     "data": {"clientId": TEST, "clientSecret": TEST, "oauthTokenData": {"access_token": TEST, "refresh_token": TEST, "token_type": "Bearer", "expires_at": 4102444800}}},
]
(OUT / "creds.json").write_text(json.dumps(creds))
wf = json.loads((HERE.parent.parent / "lead-intake.json").read_text())
wf["id"] = "liveintake"
for n in wf["nodes"]:
    if n["name"] == "Settings":
        for a in n["parameters"]["assignments"]["assignments"]:
            if a["name"] == "aiUrl":
                a["value"] = "http://127.0.0.1:8099/v1/chat/completions"
QUERY = "--query-secret" in sys.argv
if QUERY:
    # The edit SETUP.md section 11 (case 2) describes: no header auth; a "Check secret" If node straight after the Webhook;
    # its "yes" output goes to Settings, its "no" output to a Respond to Webhook node with code 401.
    hook = next(n for n in wf["nodes"] if n["name"] == "Webhook")
    hook["parameters"]["authentication"] = "none"
    hook.pop("credentials", None)
    wf["nodes"] += [
        {"id": "cs-if", "name": "Check secret", "type": "n8n-nodes-base.if", "typeVersion": 2.2, "position": [200, 0],
         "parameters": {"conditions": {"options": {"caseSensitive": True, "leftValue": "", "typeValidation": "loose", "version": 2},
                                       "conditions": [{"id": "cs-1", "leftValue": "={{ $json.query.secret }}", "rightValue": TEST,
                                                       "operator": {"type": "string", "operation": "equals"}}], "combinator": "and"}, "options": {}}},
        {"id": "cs-401", "name": "Respond 401", "type": "n8n-nodes-base.respondToWebhook", "typeVersion": 1.5, "position": [460, 160],
         "parameters": {"respondWith": "json", "responseBody": "={{ { \"ok\": false } }}", "options": {"responseCode": 401}}},
    ]
    wf["connections"]["Webhook"] = {"main": [[{"node": "Check secret", "type": "main", "index": 0}]]}
    wf["connections"]["Check secret"] = {"main": [[{"node": "Settings", "type": "main", "index": 0}], [{"node": "Respond 401", "type": "main", "index": 0}]]}
(OUT / "wf-live.json").write_text(json.dumps(wf))
r = subprocess.run(["docker", "run", "--rm", "--network", "none", "-e", "LIVE_ARGS=" + ("--query" if QUERY else ""), "-v", f"{HERE}:/e2e", "--entrypoint", "sh", os.environ.get("E2E_N8N_IMAGE", "n8nio/n8n:stable"), "/e2e/live_inner.sh"], capture_output=True, text=True)
print(r.stdout)
(OUT / "creds.json").unlink()
status = dict(re.findall(r"^(.+?): HTTP (\d+)", r.stdout, flags=re.M))
want = {"no secret": "401" if QUERY else "403", "wrong secret": "401" if QUERY else "403", "missing email": "400", "short message": "400", "good lead (real HubSpot node, no network)": "500"}
bad = {k: (status.get(k), v) for k, v in want.items() if status.get(k) != v}
failed_at = "failed at Find contact" in r.stdout
# no network: the real Write failed lead node cannot reach Google either, so after its 3 tries the caller is told to send the lead again
told = '"status":"invalid"' in r.stdout and '"status":"not_saved"' in r.stdout
print("FAIL" if bad or not failed_at or not told else "OK", bad or "", "" if failed_at else "(no 'failed at Find contact' line)", "" if told else "(the answers lack status invalid / not_saved)")
sys.exit(1 if bad or not failed_at or not told else 0)
