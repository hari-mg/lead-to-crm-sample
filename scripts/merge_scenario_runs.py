#!/usr/bin/env python3
"""Merge scenario runs and what a person read by eye into reports/scenario-run.json (the file the features check reads).

    python3 scripts/merge_scenario_runs.py --runs reports/scenario-run-plain.json reports/scenario-run-aidown.json ... \
        --observed reports/observed.json [--out reports/scenario-run.json]

run_scenarios.py cannot read HubSpot, the sheet or Slack, so it reports those parts "not_run". After someone has read them, they are written
down in observed.json: {"<scenario id>": {"passed": true, "read_by": "...", "read": ["hubspot", "sheet", "slack"], "notes": "..."}}.
A scenario is "passed" when the script found no failure AND (the script passed it, or every part it left unchecked is listed in "read" and
"passed" is true). A failed script check always wins; a later --runs file replaces an earlier one for the same id. Procedures come from
their result files, as run_scenarios.py reads them. Standard library only.
"""
import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import run_scenarios as rs  # noqa: E402


def merge(runs, observed, doc, root=ROOT):
    by_id = {}
    for run in runs:
        for row in run["scenarios"]:
            by_id[row["id"]] = row
    out = []
    for scn in doc["scenarios"]:
        row = dict(by_id.get(scn["id"]) or {"id": scn["id"], "title": scn["title"], "status": "not_run", "checked": [], "unchecked": ["no run recorded"], "failures": []})
        obs = observed.get(scn["id"])
        if row["status"] == "not_run" and obs:
            missing = [u for u in row["unchecked"] if u not in obs.get("read", [])]
            if obs.get("passed") is True and not missing and not row["failures"]:
                row.update(status="passed", checked=row["checked"] + [f"read by {obs.get('read_by', 'a person')}: " + ", ".join(obs["read"])], unchecked=[])
                row["notes"] = obs.get("notes", "")
            elif obs.get("passed") is False:
                row.update(status="failed", failures=row["failures"] + [obs.get("notes", "a person read a wrong result")])
        out.append(row)
    for proc in doc.get("procedures", []):
        out.append(rs.run_procedure(proc, root))
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--runs", nargs="+", required=True)
    ap.add_argument("--observed", required=True)
    ap.add_argument("--out", default=str(ROOT / "reports" / "scenario-run.json"))
    a = ap.parse_args()
    doc = json.loads((ROOT / "scenarios" / "scenarios.json").read_text())
    runs = [json.loads(Path(p).read_text()) for p in a.runs]
    rows = merge(runs, json.loads(Path(a.observed).read_text()), doc)
    Path(a.out).write_text(json.dumps({"generated_from": a.runs, "scenarios": rows}, indent=1))
    for r in rows:
        print(f"{r['status']:8} {r['id']:24} {'; '.join(r['failures'] or r['unchecked'])}")
    return 1 if any(r["status"] == "failed" for r in rows) else 0


if __name__ == "__main__":
    sys.exit(main())
