#!/usr/bin/env python3
"""Check the labelled lead set (SPEC 6.8) and the blind second labelling.

    python3 scripts/check_leads.py            # checks eval/leads.jsonl, and eval/blind-labels.jsonl if present

Exit 0 = every rule holds. Rules: counts (144 = 120 scored in 40/40/40, 12 duplicate
cases, 12 edge cases), unique ids, field rules, made-up emails only (.example), no
phone numbers or links to real sites, duplicate cases consistent with the email key
rule (trim and lowercase, nothing else), and every blind-labelling disagreement
resolved in eval/blind-resolutions.json before any model run.
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LABELS = {"hot", "warm", "cold"}
REQUIRED = ("id", "kind", "name", "email", "company", "message", "label", "subtype", "country_expected", "budget_usd_expected")
PHONE = re.compile(r"(?<!\d)(\+?\d[\d\s().-]{8,}\d)(?!\d)")
EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.example$", re.I)


def normalise_email(email):
    """The duplicate key (SPEC 6.3): trim spaces, lowercase. Nothing else is folded."""
    return email.strip().lower()


def problems(leads):
    out = []
    ids = [l.get("id") for l in leads]
    if len(set(ids)) != len(ids):
        out.append("duplicate ids")
    by_id = {l.get("id"): l for l in leads}
    kinds = {k: [l for l in leads if l.get("kind") == k] for k in ("scored", "duplicate", "edge")}
    if len(leads) != 144:
        out.append(f"expected 144 leads, found {len(leads)}")
    if len(kinds["scored"]) != 120:
        out.append(f"expected 120 scored leads, found {len(kinds['scored'])}")
    for label in LABELS:
        n = sum(1 for l in kinds["scored"] if l.get("label") == label)
        if n != 40:
            out.append(f"expected 40 scored {label} leads, found {n}")
    if len(kinds["duplicate"]) != 12:
        out.append(f"expected 12 duplicate cases, found {len(kinds['duplicate'])}")
    if len(kinds["edge"]) != 12:
        out.append(f"expected 12 edge cases, found {len(kinds['edge'])}")
    seen_email = {}
    for l in leads:
        lid = l.get("id", "?")
        for key in REQUIRED:
            if key not in l:
                out.append(f"{lid}: missing {key}")
        if l.get("label") not in LABELS:
            out.append(f"{lid}: bad label {l.get('label')!r}")
        msg = l.get("message", "")
        if not (20 <= len(msg) <= 1000):
            out.append(f"{lid}: message length {len(msg)} outside 20 to 1000")
        if not l.get("name", "").strip():
            out.append(f"{lid}: name is required")
        if not EMAIL.match(l.get("email", "").strip()):
            out.append(f"{lid}: email must be a made-up .example address")
        text = " ".join(str(l.get(k) or "") for k in ("name", "email", "company", "message"))
        if PHONE.search(text.replace(l.get("email", ""), "")) and l.get("subtype") not in ("spam",):
            out.append(f"{lid}: looks like it contains a phone number")
        if re.search(r"https?://(?![a-z0-9.-]+\.example)", text, re.I):
            out.append(f"{lid}: link to a real-looking site")
        if l.get("kind") != "duplicate":
            key = normalise_email(l.get("email", ""))
            if key in seen_email:
                out.append(f"{lid}: email already used by {seen_email[key]} but this is not a duplicate case")
            seen_email[key] = lid
        if l.get("kind") == "edge":
            for k in ("spam_expected", "never_hot"):
                if k not in l:
                    out.append(f"{lid}: edge case missing {k}")
        if l.get("kind") == "duplicate":
            orig = by_id.get(l.get("dup_of"))
            if orig is None or orig.get("kind") != "scored":
                out.append(f"{lid}: dup_of must name a scored lead")
                continue
            same = normalise_email(l["email"]) == normalise_email(orig["email"])
            if l.get("dup_merged_expected") is not same:
                out.append(f"{lid}: dup_merged_expected={l.get('dup_merged_expected')} disagrees with the key rule (keys equal: {same})")
            if l["email"] == orig["email"] and l.get("dup_type") != "resubmit-more-detail":
                out.append(f"{lid}: a duplicate case must differ from its original in how the email is written, or be a different address")
    return out


def blind_problems(leads, blind, resolutions):
    """blind: {id: label}. Every disagreement needs a resolution entry; every lead needs a blind label."""
    out = []
    for l in leads:
        got = blind.get(l["id"])
        if got not in LABELS:
            out.append(f"{l['id']}: no blind label")
        elif got != l["label"] and l["id"] not in resolutions:
            out.append(f"{l['id']}: intended {l['label']}, blind labeller said {got}, no resolution recorded")
    return out


def main():
    leads_path = ROOT / "eval" / "leads.jsonl"
    if not leads_path.exists():
        print(f"FAIL: {leads_path} does not exist")
        return 1
    leads = [json.loads(x) for x in leads_path.read_text(encoding="utf-8").splitlines() if x.strip()]
    bad = problems(leads)
    blind_path = ROOT / "eval" / "blind-labels.jsonl"
    if not blind_path.exists():
        bad.append("eval/blind-labels.jsonl does not exist: the blind second labelling is not done")
    else:
        blind = {r["id"]: r["label"] for r in (json.loads(x) for x in blind_path.read_text(encoding="utf-8").splitlines() if x.strip())}
        res_path = ROOT / "eval" / "blind-resolutions.json"
        resolutions = json.loads(res_path.read_text()) if res_path.exists() else {}
        bad += blind_problems(leads, blind, resolutions)
    for b in bad:
        print("FAIL:", b)
    print("OK" if not bad else f"{len(bad)} problem(s)")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
