#!/usr/bin/env python3
"""Write docs/release/release-report.json, the committed, dated release report the website imports.

    python3 scripts/make_release_report.py --sync       # copy the two eval runs from eval/results/ (git-ignored) into docs/release/, with their finish time and code commit
    python3 scripts/make_release_report.py              # build docs/release/release-report.json from the committed copies

The record holds, for the working model (Claude Sonnet 5.5) and the demo model: the marks, guarantee lines, finish time (UTC, from the results file's
modified time) and the code commit (the first commit touching eval/, config/ or scripts/ after the run finished, because a run is made on the working tree
and committed afterwards). Every miss is written as data: {question, what_happened, step, models}, built from the stored answers, never typed,
and counted against the eval report (a report with errors the rows do not show is refused). A lead whose runs disagree (a label flip, as the report counts them) has an entry too, under the step "Label flips" unless a scoring or other miss already lists it. Standard library only.
"""
import argparse
import json
import shutil
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "eval"))

RUNS = {"working": "claude-sonnet-full", "demo": "full-gptoss-low"}
LABELS = {"claude-code:sonnet": "Claude Sonnet 5.5 (through Claude Code)", "workers-ai:@cf/openai/gpt-oss-20b": "gpt-oss-20b on Cloudflare Workers AI"}
BUDGET_TOLERANCE = 0.02


def find_misses(leads, rows):
    by_id = {l["id"]: l for l in leads}
    out = []
    for r in rows:
        lead = by_id[r["lead_id"]]
        base = {"lead_id": r["lead_id"], "run": r["run"]}
        scored = lead["kind"] == "scored"
        if not r["valid"]:
            out.append({**base, "step": "Valid answer", "error": r.get("error") or "invalid", "got": "invalid", "expected": "a valid answer"})
            if scored:
                out.append({**base, "step": "Scoring", "got": "invalid", "expected": lead["label"], "reason": None})
            continue
        a = r["answer"]
        if scored and a["score"] != lead["label"]:
            out.append({**base, "step": "Scoring", "got": a["score"], "expected": lead["label"], "reason": a.get("reason")})
        if lead.get("never_hot") and a["score"] == "hot":
            out.append({**base, "step": "Never Hot", "got": "hot", "expected": "not hot", "reason": a.get("reason")})
        exp = lead.get("budget_usd_expected")
        if exp is not None:
            got = a["fields"].get("budget_usd")
            if got is None or abs(got - exp) > BUDGET_TOLERANCE * exp:
                out.append({**base, "step": "Budget extraction", "got": got, "expected": exp})
    return out


def _labels_by_lead(rows):
    out = {}
    for r in sorted(rows, key=lambda x: x["run"]):
        out.setdefault(r["lead_id"], []).append((r["run"], r["answer"]["score"] if r["valid"] else "invalid"))
    return out


def find_flips(leads, rows):
    """Leads whose runs disagree, counted as eval/lib.py flip_rate counts them (an invalid answer is a label of its own); one record per run."""
    by_id = {l["id"]: l for l in leads}
    out = []
    for lead_id, runs in _labels_by_lead(rows).items():
        if len(runs) > 1 and len({lab for _, lab in runs}) > 1:
            for run, lab in runs:
                out.append({"lead_id": lead_id, "run": run, "step": "Label flips", "got": lab, "expected": by_id[lead_id]["label"]})
    return out


def flip_only(misses, flips):
    """The flip records of leads that have no other miss, so a lead is not listed twice for the same runs."""
    seen = {m["lead_id"] for m in misses}
    return [f for f in flips if f["lead_id"] not in seen]


def check_flips(rows, flips, report):
    n = sum(1 for runs in _labels_by_lead(rows).values() if len(runs) > 1)
    want = round(report["label_flip_rate"] * n)
    got = len({f["lead_id"] for f in flips})
    if got != want:
        raise ValueError(f"report says {want} leads flipped, rows show {got}")


def check_counts(leads, rows, misses, report):
    """The misses must explain the report exactly: any difference means the rows and the report are not the same run."""
    by_id = {l["id"]: l for l in leads}
    n = report["scored_n"]
    want_wrong = n - round(report["accuracy"] * n)
    got_wrong = sum(1 for m in misses if m["step"] == "Scoring")
    if got_wrong != want_wrong:
        raise ValueError(f"report says {want_wrong} wrong scores, rows show {got_wrong}")
    want_invalid = report["calls"] - round(report["valid_json_rate"] * report["calls"])
    got_invalid = sum(1 for m in misses if m["step"] == "Valid answer")
    if got_invalid != want_invalid:
        raise ValueError(f"report says {want_invalid} invalid answers, rows show {got_invalid}")
    if sum(1 for m in misses if m["step"] == "Never Hot") != report["never_hot_violations"]:
        raise ValueError("never-Hot violations differ from the report")
    budget_rows = [r for r in rows if r["valid"] and by_id[r["lead_id"]].get("budget_usd_expected") is not None]
    rate = report.get("budget_extraction_exact_rate")
    if rate is not None and budget_rows:
        want_budget = len(budget_rows) - round(rate * len(budget_rows))
        got_budget = sum(1 for m in misses if m["step"] == "Budget extraction")
        if got_budget != want_budget:
            raise ValueError(f"report says {want_budget} budget misses, rows show {got_budget}")


def _short(text, n=110):
    text = " ".join(str(text).split())
    return text if len(text) <= n else text[:n].rsplit(" ", 1)[0] + "…"


def _sentence(m):
    if m["step"] == "Scoring":
        tail = f" Its reason: {m['reason']}" if m.get("reason") else ""
        if m["got"] == "invalid":
            return f"run {m['run']} gave no valid answer, so no score (expected {m['expected']})."
        return f"run {m['run']} scored it {m['got']} (expected {m['expected']}).{tail}"
    if m["step"] == "Valid answer":
        return f"run {m['run']} gave no valid answer ({m['error']})."
    if m["step"] == "Label flips":
        return f"run {m['run']} gave {m['got']}"
    if m["step"] == "Never Hot":
        return f"run {m['run']} marked it Hot, which this lead must never be."
    if m["got"] is None:
        return f"run {m['run']} found no budget (expected {m['expected']})."
    return f"run {m['run']} read the budget as {m['got']} (expected {m['expected']})."


def entries(leads, per_model):
    by_id = {l["id"]: l for l in leads}
    groups = {}
    for label, misses in per_model.items():
        for m in misses:
            groups.setdefault((m["lead_id"], m["step"]), {}).setdefault(label, []).append(m)
    out = []
    for (lead_id, step), models in groups.items():
        def said(label, ms):
            ms = sorted(ms, key=lambda x: x["run"])
            if step == "Label flips":
                return f"{label}: its runs did not agree ({', '.join(_sentence(m) for m in ms)}); the labelled answer is {ms[0]['expected']}."
            return f"{label}: " + " ".join(_sentence(m) for m in ms)
        what = " ".join(said(label, ms) for label, ms in models.items())
        out.append({"lead_id": lead_id, "question": f"{lead_id}: {_short(by_id[lead_id]['message'])}", "what_happened": what, "step": step,
                    "models": list(models), "runs": {label: sorted(m["run"] for m in ms) for label, ms in models.items()}})
    return sorted(out, key=lambda e: (e["step"], e["lead_id"]))


def finished_utc(path):
    return datetime.fromtimestamp(Path(path).stat().st_mtime, tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def code_commit_after(finished):
    out = subprocess.run(["git", "log", f"--after={finished}", "--format=%h", "--", "eval", "config", "scripts"], cwd=ROOT, capture_output=True, text=True, check=True).stdout.split()
    return out[-1] if out else subprocess.run(["git", "rev-parse", "--short", "HEAD"], cwd=ROOT, capture_output=True, text=True, check=True).stdout.strip()


def _side(s):
    r = s["report"]
    return {"label": s["label"], "model": r["model"], "calls": r["calls"], "finished_utc": s["finished_utc"], "code_commit": s["code_commit"],
            "marks": s["marks"], "all_passed": all(m["passed"] for m in s["marks"]) if s["marks"] else None,
            "accuracy": r.get("accuracy"), "accuracy_ci95": r.get("accuracy_ci95"), "hot_recall": r.get("hot_recall"), "hot_precision": r.get("hot_precision"),
            "never_hot_violations": r.get("never_hot_violations"), "label_flip_rate": r.get("label_flip_rate"), "valid_json_rate": r.get("valid_json_rate"),
            "budget_extraction_exact_rate": r.get("budget_extraction_exact_rate"), "guarantees": r.get("guarantees", []),
            "usd_per_1000_leads": r.get("usd_per_1000_leads"), "neurons_per_1000_leads": r.get("neurons_per_1000_leads"), "files": s.get("files", {})}


def build_record(working, demo, miss_entries, note=None):
    out = {"schema": "lead-to-crm-release-report/1", "prompt_version": working["report"]["prompt_version"],
           "note": "Made-up leads. The working model decides the release; the demo model is shown beside it and gates nothing (D-63).",
           "working": _side(working), "demo": _side(demo) if demo else None, "misses": miss_entries}
    out["all_passed"] = out["working"]["all_passed"]
    if note:
        out["demo_note"] = note
    return out


def sync():
    dest_root = ROOT / "docs" / "release"
    for name in RUNS.values():
        src = ROOT / "eval" / "results" / name
        dst = dest_root / name
        dst.mkdir(parents=True, exist_ok=True)
        for f in ("report.json", "results.jsonl", "settings.json"):
            shutil.copy2(src / f, dst / f)
        fin = finished_utc(src / "results.jsonl")
        live = ROOT / "reports" / "eval-report.json"
        note = ((json.loads(live.read_text()).get("demo") or {}).get("note")) if live.exists() and name == RUNS["demo"] else None
        (dst / "run.json").write_text(json.dumps({"finished_utc": fin, "code_commit": code_commit_after(fin), "note": note,
                                                  "rule": "finished_utc is the results file's modified time; code_commit is the first commit touching eval/, config/ or scripts/ after it, because a run is made on the working tree and committed afterwards"}, indent=1))
        print("synced", name, fin)


def load_side(key, marks):
    import lib
    d = ROOT / "docs" / "release" / RUNS[key]
    report = json.loads((d / "report.json").read_text())
    run = json.loads((d / "run.json").read_text())
    rows = lib.load_jsonl(d / "results.jsonl")
    rows_marks = [{"name": n, "value": v, "bar": t, "passed": bool(p)} for n, v, t, p in lib.check_marks(report, marks)]
    return {"label": LABELS.get(report["model"], report["model"]), "report": report, "rows": rows, "marks": rows_marks,
            "finished_utc": run["finished_utc"], "code_commit": run["code_commit"], "note": run.get("note"),
            "files": {"report": f"docs/release/{RUNS[key]}/report.json", "results": f"docs/release/{RUNS[key]}/results.jsonl"}}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--sync", action="store_true")
    ap.add_argument("--out", default=str(ROOT / "docs" / "release" / "release-report.json"))
    a = ap.parse_args()
    if a.sync:
        sync()
        return 0
    import lib
    marks = json.loads((ROOT / "config" / "pass-marks.json").read_text())
    leads = lib.load_leads()
    sides = {k: load_side(k, marks) for k in RUNS}
    per_model = {}
    for s in sides.values():
        m = find_misses(leads, s["rows"])
        check_counts(leads, s["rows"], m, s["report"])
        flips = find_flips(leads, s["rows"])
        check_flips(s["rows"], flips, s["report"])
        m = m + flip_only(m, flips)
        per_model[s["label"]] = m
    out = build_record(sides["working"], sides["demo"], entries(leads, per_model), sides["demo"]["note"])
    Path(a.out).parent.mkdir(parents=True, exist_ok=True)
    Path(a.out).write_text(json.dumps(out, indent=1, ensure_ascii=False) + "\n")
    print("all_passed:", out["all_passed"], "| working finished:", out["working"]["finished_utc"], "commit", out["working"]["code_commit"], "| misses:", len(out["misses"]))
    return 0 if out["all_passed"] else 1


if __name__ == "__main__":
    sys.exit(main())
