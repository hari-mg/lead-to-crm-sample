#!/usr/bin/env python3
"""Fill the Settings nodes of the four pack files with one instance's values, for a local test n8n.

    python3 pack/tools/make_instance.py            reads pack/local/instance/values.json, writes pack/local/instance/*.json

The output folder is git-ignored: real ids never go into the repo, and the files in pack/ keep their placeholders (the pack check
fails if they do not). Only values that look like ids or addresses go here; credentials (keys, tokens) are never in these files.
values.json:  {"errorWorkflowId": "<id>", "settings": {"sheetId": "...", "ownerSlackIds": {"Maya": "U..."}, ...}}  (keys are Settings assignment names)
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
FILES = ["lead-intake", "errors", "replay-failed-leads", "follow-up-nudge"]


def patch(workflow, settings):
    hit = set()
    for node in workflow["nodes"]:
        if node["name"] != "Settings":
            continue
        for a in node["parameters"]["assignments"]["assignments"]:
            if a["name"] in settings:
                v = settings[a["name"]]
                a["value"] = json.dumps(v) if a["type"] == "object" and not isinstance(v, str) else v
                hit.add(a["name"])
    return hit


def main():
    values = json.loads((ROOT / "pack" / "local" / "instance" / "values.json").read_text(encoding="utf-8"))
    settings = values.get("settings", {})
    out = ROOT / "pack" / "local" / "instance"
    seen = set()
    err_id = values.get("errorWorkflowId")  # the Errors workflow's id in this n8n; the other workflows name it as their error workflow
    for f in FILES:
        w = json.loads((ROOT / "pack" / f"{f}.json").read_text(encoding="utf-8"))
        seen |= patch(w, settings)
        if err_id and f != "errors":
            w.setdefault("settings", {})["errorWorkflow"] = err_id
        (out / f"{f}.json").write_text(json.dumps(w, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    missing = set(settings) - seen
    if missing:
        sys.exit(f"these settings are in values.json but in no Settings node: {sorted(missing)}")
    print(f"wrote {len(FILES)} files to {out} with {len(seen)} settings filled: {sorted(seen)}")


if __name__ == "__main__":
    main()
