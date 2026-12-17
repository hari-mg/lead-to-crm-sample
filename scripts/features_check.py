#!/usr/bin/env python3
"""Features check (SPEC 6.8, "The pages (D-59)"; runs on every commit).

    python3 scripts/features_check.py        # exit 0 = every rule holds

Rules:
  1. every feature in features.json names at least one test;
  2. every named test appears in the latest test reports and passed (a tag with no tests behind it fails);
  3. every feature not in the demo has a "Not in this demo" line and a screenshot or report file that exists, or a video time;
  4. the case study's feature list, the Upwork captions and the twin's lines match what scripts/gen_features.py makes from the file;
  5. every page and caption file says "Sample project, made-up data";
  6. no email address or phone number on any page.

Reports (written by the test runs, read here, never edited by hand):
  reports/twin-tests.json       vitest JSON: testResults[].assertionResults[] {fullName, status}; tag = "[twin.x]" in the title
  reports/scenario-run.json     {"scenarios": [{"id": "new-hot", "status": "passed"}]}
  reports/eval-report.json      {"all_passed": true}   (the pass marks in config/pass-marks.json)
  reports/pack-check.json       {"ok": true}
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MARK = "Sample project, made-up data"
PAGES = ["docs/case-study-features.md", "docs/upwork-captions.md", "twin/public/index.html"]
EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
PHONE = re.compile(r"(?<![\w/.-])(\+?\d[\d\s().-]{8,}\d)(?![\w.-])")


def load_reports(root):
    def read(name):
        p = root / "reports" / name
        return json.loads(p.read_text(encoding="utf-8")) if p.exists() else None
    return {"twin": read("twin-tests.json"), "scenarios": read("scenario-run.json"),
            "eval": read("eval-report.json"), "pack": read("pack-check.json")}


def test_status(tag, reports):
    """Return 'passed', 'failed' or 'missing' for one tag like twin.cap."""
    kind, _, name = tag.partition(".")
    if kind == "twin":
        rep = reports["twin"]
        if not rep:
            return "missing"
        tests = [a for f in rep.get("testResults", []) for a in f.get("assertionResults", []) if f"[{tag}]" in a.get("fullName", a.get("title", ""))]
        if not tests:
            return "missing"
        return "passed" if all(t["status"] == "passed" for t in tests) else "failed"
    if kind == "scenario":
        rep = reports["scenarios"]
        rows = [s for s in (rep or {}).get("scenarios", []) if s["id"] == name]
        if not rows:
            return "missing"
        return "passed" if all(s["status"] == "passed" for s in rows) else "failed"
    if kind == "eval" and name == "pass-marks":
        rep = reports["eval"]
        return "missing" if rep is None else ("passed" if rep.get("all_passed") is True else "failed")
    if kind == "pack" and name == "check":
        rep = reports["pack"]
        return "missing" if rep is None else ("passed" if rep.get("ok") is True else "failed")
    return "missing"


def check_features(data, reports, root=ROOT):
    out = []
    for f in data["features"]:
        fid = f.get("id", "?")
        if not f.get("tests"):
            out.append(f"{fid}: names no test")
        for tag in f.get("tests", []):
            st = test_status(tag, reports)
            if st != "passed":
                out.append(f"{fid}: test {tag} is {st} in the latest reports")
        if not f.get("in_demo"):
            line = f.get("not_in_demo_line") or ""
            if not line.startswith("Not in this demo:"):
                out.append(f"{fid}: not in the demo but has no 'Not in this demo:' line")
            shown = f.get("shown") or {}
            files = [shown.get("screenshot"), shown.get("report")]
            ok = any(p and (root / p).exists() for p in files) or shown.get("video_seconds") is not None
            if not ok:
                out.append(f"{fid}: no screenshot, report or video time that exists")
        elif f.get("in_demo"):
            shown = f.get("shown") or {}
            if not ((shown.get("screenshot") and (root / shown["screenshot"]).exists()) or shown.get("video_seconds") is not None):
                out.append(f"{fid}: in the demo but no screenshot or video time that exists")
    return out


def check_pages(root=ROOT):
    out = []
    for rel in PAGES:
        p = root / rel
        if not p.exists():
            out.append(f"{rel}: does not exist")
            continue
        text = p.read_text(encoding="utf-8")
        if MARK not in text:
            out.append(f"{rel}: lacks '{MARK}'")
        if EMAIL.search(text):
            out.append(f"{rel}: contains an email address ({EMAIL.search(text).group(0)})")
        plain = re.sub(r"<[^>]+>", " ", text)
        if PHONE.search(plain):
            out.append(f"{rel}: contains a phone number ({PHONE.search(plain).group(0)})")
    return out


def check_generated(root=ROOT):
    sys.path.insert(0, str(root / "scripts"))
    import gen_features
    out = []
    for rel, want in gen_features.render_all(json.loads((root / "features.json").read_text(encoding="utf-8"))).items():
        p = root / rel
        if not p.exists():
            out.append(f"{rel}: not generated (run scripts/gen_features.py)")
        elif p.read_text(encoding="utf-8") != want:
            out.append(f"{rel}: differs from what features.json generates (run scripts/gen_features.py)")
    return out


def main():
    data = json.loads((ROOT / "features.json").read_text(encoding="utf-8"))
    bad = check_features(data, load_reports(ROOT)) + check_pages() + check_generated()
    for b in bad:
        print("FAIL:", b)
    print("OK" if not bad else f"{len(bad)} problem(s)")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
