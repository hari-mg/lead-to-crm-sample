import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import agreement_check as ac  # noqa: E402


class Agreement(unittest.TestCase):
    leads = [json.loads(l) for l in (ROOT / "eval" / "leads.jsonl").read_text(encoding="utf-8").splitlines() if l.strip()]

    def test_picks_ten_scored_leads_4_3_3_and_the_same_ten_each_time(self):
        a, b = ac.pick_leads(self.leads), ac.pick_leads(list(reversed(self.leads)))
        self.assertEqual([l["id"] for l in a], [l["id"] for l in b])
        self.assertEqual([l["label"] for l in a].count("hot"), 4)
        self.assertEqual(len(a), 10)
        self.assertTrue(all(l["kind"] == "scored" for l in a))

    def test_payload_email_is_unique_per_run_and_fixed_for_hubspot(self):
        p = ac.make_payload(self.leads[0], "r1", ".com")
        self.assertIn(".r1@", p["email"])
        self.assertEqual(p["email"].count("@"), 1)
        self.assertTrue(ac.make_payload({"email": "a@b.example", "name": "n", "company": "c", "message": "m"}, "r", ".com")["email"].endswith(".example.com"))

    def sent(self, scores):
        return {"model": "m", "prompt_version": "v", "leads": [{"lead_id": f"L{i}", "email": f"e{i}@x.com", "eval_score": s} for i, s in enumerate(scores)]}

    def sheet(self, scores):
        return [["email", "score"]] + [[f"E{i}@x.com", s] for i, s in enumerate(scores)]

    def test_nine_of_ten_passes_eight_fails(self):
        want = ["hot"] * 4 + ["warm"] * 3 + ["cold"] * 3
        got9 = list(want); got9[0] = "warm"
        got8 = list(got9); got8[5] = "cold"
        self.assertTrue(ac.compare(self.sent(want), self.sheet(got9))["passed"])
        self.assertFalse(ac.compare(self.sent(want), self.sheet(got8))["passed"])

    def test_a_missing_sheet_row_is_a_mismatch_and_fewer_than_ten_never_passes(self):
        want = ["hot"] * 10
        self.assertEqual(ac.compare(self.sent(want), self.sheet(want[:8]))["matches"], 8)
        self.assertFalse(ac.compare(self.sent(want[:9]), self.sheet(want[:9]))["passed"])


if __name__ == "__main__":
    unittest.main()
