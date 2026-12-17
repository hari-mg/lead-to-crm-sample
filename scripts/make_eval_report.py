#!/usr/bin/env python3
"""Write reports/eval-report.json, the one file the features check, the video's model card and the pages read for quality numbers.

    python3 scripts/make_eval_report.py --working eval/results/claude-sonnet-full/report.json \
        [--demo eval/results/full-gptoss-low/report.json] [--demo-note TEXT] [--out reports/eval-report.json]

D-63: the working model's report decides all_passed; the demo model's marks are listed beside it and gate nothing. Every number is copied
from the two eval reports, never typed. Both reports must use the same prompt version. Standard library only.
"""
import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "eval"))
import lib  # noqa: E402


def side(report, marks):
    rows = lib.check_marks(report, marks)
    return {
        "model": report["model"],
        "calls": report["calls"],
        "marks": [{"name": n, "value": v, "bar": t, "passed": bool(p)} for n, v, t, p in rows],
        "all_passed": all(p for *_, p in rows),
        "accuracy": report["accuracy"],
        "accuracy_ci95": report["accuracy_ci95"],
        "hot_recall": report["hot_recall"],
        "hot_precision": report["hot_precision"],
        "never_hot_violations": report["never_hot_violations"],
        "label_flip_rate": report["label_flip_rate"],
        "valid_json_rate": report["valid_json_rate"],
        "guarantees": report["guarantees"],
        "usd_per_1000_leads": report.get("usd_per_1000_leads"),
        "neurons_per_1000_leads": report.get("neurons_per_1000_leads"),
    }


def build(working, demo, marks, demo_note=None):
    if demo is not None and demo["prompt_version"] != working["prompt_version"]:
        raise ValueError(f"prompt versions differ: {working['prompt_version']} and {demo['prompt_version']}")
    w = side(working, marks)
    d = side(demo, marks) if demo is not None else None
    if d is not None and demo_note:
        d["note"] = demo_note
    return {"prompt_version": working["prompt_version"], "all_passed": w["all_passed"], "working": w, "demo": d,
            "note": "The working model decides all_passed. The demo model is shown beside it and gates nothing (D-63)."}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--working", required=True)
    ap.add_argument("--demo")
    ap.add_argument("--demo-note")
    ap.add_argument("--out", default=str(ROOT / "reports" / "eval-report.json"))
    a = ap.parse_args()
    marks = json.loads((ROOT / "config" / "pass-marks.json").read_text())
    out = build(json.loads(Path(a.working).read_text()), json.loads(Path(a.demo).read_text()) if a.demo else None, marks, a.demo_note)
    Path(a.out).parent.mkdir(parents=True, exist_ok=True)
    Path(a.out).write_text(json.dumps(out, indent=1))
    print("all_passed:", out["all_passed"], "| working:", out["working"]["model"], "| demo:", out["demo"]["model"] if out["demo"] else None)
    return 0 if out["all_passed"] else 1


if __name__ == "__main__":
    sys.exit(main())
