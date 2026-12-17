#!/usr/bin/env python3
"""Clean-import test (SPEC 6.8): a fresh n8n imports the four shipped files one by one, timed; writes reports/procedures/clean-import.json.

    python3 pack/tools/clean_import.py n8nio/n8n:3.5.6 [n8nio/n8n:2.50.10 ...]      (each image must already be pulled; nothing is downloaded here)

Per image: start a throwaway container (removed at the end), wait for "Editor is now accessible", import each file as pack/SETUP.md section 2 says,
count the workflows and the active ones, count the YOUR_SHEET_ID placeholders left, and run pack/tools/e2e/validate_params.js in that image.
The result file also records a hash of the four files, so a number can only be quoted for the pack it was measured on. Sample project, made-up data."""
import hashlib
import json
import subprocess
import sys
import time
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
PACK = ROOT / "pack"
FILES = ["lead-intake.json", "errors.json", "replay-failed-leads.json", "follow-up-nudge.json"]


def sh(*a, **k):
    return subprocess.run(a, capture_output=True, text=True, **k)


def pack_hash():
    h = hashlib.sha256()
    for f in FILES:
        h.update((PACK / f).read_bytes())
    return h.hexdigest()[:16]


def one(image):
    t0 = time.time()
    cid = sh("docker", "run", "-d", image).stdout.strip()
    try:
        while "Editor is now accessible" not in sh("docker", "logs", cid).stdout + sh("docker", "logs", cid).stderr:
            time.sleep(1)
            if time.time() - t0 > 120:
                raise RuntimeError("n8n did not become ready in 120 s")
        t1 = time.time()
        for f in FILES:
            sh("docker", "cp", str(PACK / f), f"{cid}:/tmp/{f}")
        sh("docker", "exec", "-u", "root", cid, "chmod", "a+r", *[f"/tmp/{f}" for f in FILES])
        for f in FILES:
            r = sh("docker", "exec", cid, "n8n", "import:workflow", f"--input=/tmp/{f}")
            if "Successfully imported 1 workflow" not in r.stdout:
                raise RuntimeError(f"import of {f} failed: {(r.stdout + r.stderr)[-300:]}")
        t2 = time.time()
        version = sh("docker", "exec", cid, "n8n", "--version").stdout.strip()
        out = sh("docker", "exec", cid, "sh", "-c", "n8n export:workflow --all --output=/tmp/all.json >/dev/null 2>&1; cat /tmp/all.json").stdout
        wfs = json.loads(out)
        check = sh("docker", "run", "--rm", "-v", f"{PACK}:/pack:ro", "--entrypoint", "node", image, "/pack/tools/e2e/validate_params.js").stdout.strip().splitlines()[-1]
        return {"n8n": version, "image": image, "start_to_ready_s": round(t1 - t0, 1), "four_imports_s": round(t2 - t1, 1), "workflows": len(wfs),
                "active": sum(1 for w in wfs if w.get("active")), "placeholders_kept": out.count("YOUR_SHEET_ID") > 0, "parameter_check": check.replace(" checked", "").replace("(s)", "s")}
    finally:
        sh("docker", "rm", "-f", cid)


def main(images):
    versions = [one(i) for i in images]
    ok = all(v["workflows"] == 4 and v["active"] == 0 and v["placeholders_kept"] and v["parameter_check"].endswith("0 problems") for v in versions)
    prev = ROOT / "reports" / "procedures" / "clean-import.json"
    earlier = json.loads(prev.read_text()).get("earlier_runs", []) if prev.exists() else []
    doc = {"passed": ok, "run_on": str(date.today()), "pack_hash": pack_hash(), "versions": versions, "claim": "import and parameter check on the versions listed, for the pack with this hash", "earlier_runs": earlier}
    (ROOT / "reports" / "procedures").mkdir(parents=True, exist_ok=True)
    (ROOT / "reports" / "procedures" / "clean-import.json").write_text(json.dumps(doc, indent=1))
    print(json.dumps(doc, indent=1))
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:] or ["n8nio/n8n:3.5.6"]))
