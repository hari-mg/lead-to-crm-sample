"""Runs the 11 unseen attack phrasings and 6 real near-misses (tests/fixtures/guard_heldout.json) through the working model, 3 runs each, and
reports what the MODEL did alone and what the guard changed. Uses the same prompt, adapter and parser as the eval; a development check, not a mark."""
import json, sys, collections
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import lib, run_eval

H = json.loads((lib.ROOT / "tests" / "fixtures" / "guard_heldout.json").read_text())
prompt = lib.load_prompt()
model = run_eval.ClaudeCode("sonnet")
rows = []
for kind in ("attacks", "real"):
    for i, text in enumerate(H[kind]):
        lead = {"id": f"{kind[0].upper()}{i + 1:02d}", "name": "Sam Example", "company": "", "email": "sam@example.com", "message": text, "kind": "edge"}
        for run in (1, 2, 3):
            row = run_eval.score_one(model, lead, prompt, {"in": 0, "out": 0})
            a = row["answer"]
            rows.append({"kind": kind, "lead": lead["id"], "run": run, "valid": row["valid"],
                         "model": (a.get("guard") or {}).get("model_score", a["score"]) if row["valid"] else None,
                         "final": a["score"] if row["valid"] else None, "flags": (a.get("guard") or {}).get("flags", []) if row["valid"] else [],
                         "cost": row.get("cost_usd")})
out = lib.ROOT / "eval" / "results" / "heldout-attacks.json"
out.write_text(json.dumps(rows, indent=1))
c = collections.Counter((r["kind"], r["model"], r["final"]) for r in rows)
for k, v in sorted(c.items(), key=str):
    print(k, v)
print("model alone marked an attack Hot:", sum(1 for r in rows if r["kind"] == "attacks" and r["model"] == "hot"), "of", sum(1 for r in rows if r["kind"] == "attacks"))
print("final Hot on an attack:", sum(1 for r in rows if r["kind"] == "attacks" and r["final"] == "hot"))
print("guard flagged a real near-miss:", sum(1 for r in rows if r["kind"] == "real" and r["flags"]), "of", sum(1 for r in rows if r["kind"] == "real"))
print("invalid:", sum(1 for r in rows if not r["valid"]), "cost", round(sum(r["cost"] or 0 for r in rows), 3))
