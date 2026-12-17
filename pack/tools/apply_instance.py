#!/usr/bin/env python3
"""Put the pack into the local test n8n (Docker container lead-pack-n8n) with this instance's values, optionally broken on purpose.

    python3 pack/tools/apply_instance.py                       normal: settings from pack/local/instance/values.json
    python3 pack/tools/apply_instance.py --set aiUrl=http://host.docker.internal:9/v1/chat/completions     (AI endpoint down)
    python3 pack/tools/apply_instance.py --break-hubspot       the HubSpot nodes use a credential holding a wrong key
    python3 pack/tools/apply_instance.py --publish nudge       also publish the Follow-up nudge (Errors and Lead intake always)

values.json also needs "workflowIds": {"lead-intake": "<id>", ...} (the ids n8n gave the first import: import without an id makes a copy).
Writes only into pack/local/instance/ (git-ignored). Real keys are never touched: --break-hubspot adds a second credential and
points the nodes at it; running without it points them back.
"""
import argparse
import json
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import make_instance as mi  # noqa: E402

ROOT = mi.ROOT
CONTAINER = "lead-pack-n8n"
BAD = {"id": "hubspot-bad", "name": "HubSpot bad key"}
PUBLISH = {"lead-intake": "lead-intake", "errors": "errors", "nudge": "follow-up-nudge", "replay": "replay-failed-leads"}


def sh(*a, check=True):
    r = subprocess.run(a, capture_output=True, text=True)
    if check and r.returncode:
        sys.exit(f"{' '.join(a[:4])}: {r.stderr.strip()[:300]}")
    return r.stdout


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--set", action="append", default=[], help="Settings override, name=value (a number stays a number)")
    ap.add_argument("--break-hubspot", action="store_true")
    ap.add_argument("--publish", action="append", default=[], choices=sorted(PUBLISH))
    args = ap.parse_args()
    inst = ROOT / "pack" / "local" / "instance"
    values = json.loads((inst / "values.json").read_text(encoding="utf-8"))
    settings = dict(values.get("settings", {}))
    for kv in args.set:
        k, _, v = kv.partition("=")
        settings[k] = float(v) if v.replace(".", "", 1).isdigit() and "." in v else int(v) if v.isdigit() else v
    ids = values["workflowIds"]
    err_id = values.get("errorWorkflowId")
    for f in mi.FILES:
        w = json.loads((ROOT / "pack" / f"{f}.json").read_text(encoding="utf-8"))
        mi.patch(w, settings)
        w["id"] = ids[f]
        if err_id and f != "errors":
            w.setdefault("settings", {})["errorWorkflow"] = err_id
        if args.break_hubspot:
            for n in w["nodes"]:
                if "hubspotAppToken" in (n.get("credentials") or {}):
                    n["credentials"]["hubspotAppToken"] = dict(BAD)
        (inst / f"{f}.json").write_text(json.dumps(w, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    sh("docker", "exec", CONTAINER, "mkdir", "-p", "/tmp/inst")
    if args.break_hubspot:
        cred = [{"id": BAD["id"], "name": BAD["name"], "type": "hubspotAppToken", "data": {"appToken": "pat-na2-not-a-real-key"}}]
        (inst / "bad-cred.json").write_text(json.dumps(cred))
        sh("docker", "cp", str(inst / "bad-cred.json"), f"{CONTAINER}:/tmp/bad-cred.json")
        sh("docker", "exec", "-u", "root", CONTAINER, "chmod", "644", "/tmp/bad-cred.json")
        sh("docker", "exec", CONTAINER, "n8n", "import:credentials", "--input=/tmp/bad-cred.json")
        (inst / "bad-cred.json").unlink()
    for f in mi.FILES:
        sh("docker", "cp", str(inst / f"{f}.json"), f"{CONTAINER}:/tmp/inst/{f}.json")
    sh("docker", "exec", "-u", "root", CONTAINER, "chmod", "-R", "a+r", "/tmp/inst")
    print(sh("docker", "exec", CONTAINER, "n8n", "import:workflow", "--separate", "--input=/tmp/inst").strip().splitlines()[-1])
    for key in ["lead-intake", "errors"] + [PUBLISH[p] for p in args.publish]:
        sh("docker", "exec", CONTAINER, "n8n", "publish:workflow", f"--id={ids[key]}")
    sh("docker", "restart", CONTAINER)
    for _ in range(40):
        time.sleep(2)
        try:
            urllib.request.urlopen(urllib.request.Request("http://localhost:5678/webhook/lead-intake", data=b"{}", method="POST"), timeout=3)
        except urllib.error.HTTPError as e:
            if e.code == 403:
                print("n8n is up (webhook answers 403 without the secret)")
                return
        except Exception:
            pass
    sys.exit("n8n did not come back")


if __name__ == "__main__":
    main()
