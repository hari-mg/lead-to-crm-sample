import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import swap_check as sc  # noqa: E402

WANT = ["hot"] * 4 + ["warm"] * 3 + ["cold"] * 3


def sent(model, scores, tag):
    return {"tag": tag, "model": model, "prompt_version": "score-v3", "leads": [{"lead_id": f"L{i}", "email": f"e{i}@x.com", "intended": WANT[i], "eval_score": s} for i, s in enumerate(scores)]}


def sheet(scores):
    return [["email", "score"]] + [[f"e{i}@x.com", s] for i, s in enumerate(scores)]


class Swap(unittest.TestCase):
    def one(self, tag, model, eval_scores, sheet_scores):
        return sc.compare_tag(sent(model, eval_scores, tag), sheet(sheet_scores))

    def test_each_model_is_compared_with_its_own_eval_score(self):
        r = self.one("ollama", "gpt-oss:20b", WANT, WANT)
        self.assertTrue(r["passed"])
        self.assertEqual(r["tag"], "ollama")
        self.assertEqual(r["matches"], 10)

    def test_both_must_pass_and_the_same_ten_leads_must_be_used(self):
        a = self.one("ollama", "gpt-oss:20b", WANT, WANT)
        b = self.one("workers-ai", "@cf/openai/gpt-oss-20b", WANT, WANT)
        r = sc.combine([a, b])
        self.assertTrue(r["passed"])
        self.assertEqual(r["lead_ids"], [f"L{i}" for i in range(10)])
        self.assertEqual(sorted(r["runs"]), ["ollama", "workers-ai"])

    def test_one_failing_run_fails_the_swap(self):
        bad = list(WANT)
        for i in (0, 1, 5):
            bad[i] = "cold" if bad[i] != "cold" else "hot"
        a = self.one("ollama", "gpt-oss:20b", WANT, WANT)
        b = self.one("workers-ai", "@cf/openai/gpt-oss-20b", WANT, bad)
        self.assertFalse(sc.combine([a, b])["passed"])

    def test_a_missing_run_is_not_a_pass(self):
        a = self.one("ollama", "gpt-oss:20b", WANT, WANT)
        self.assertFalse(sc.combine([a])["passed"])

    def test_different_lead_sets_are_refused(self):
        a = self.one("ollama", "m1", WANT, WANT)
        b = self.one("workers-ai", "m2", WANT, WANT)
        b["lead_ids"] = b["lead_ids"][:9] + ["Lx"]
        self.assertFalse(sc.combine([a, b])["passed"])

    def test_the_report_names_what_changed_between_the_runs(self):
        a = self.one("ollama", "m1", WANT, WANT)
        b = self.one("workers-ai", "m2", WANT, WANT)
        self.assertEqual(sc.combine([a, b])["only_changed"], ["aiUrl", "aiModel", "aiReasoningEffort", "the AI endpoint key credential"])


if __name__ == "__main__":
    unittest.main()
