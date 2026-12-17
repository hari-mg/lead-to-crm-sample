import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import make_eval_report as mer  # noqa: E402

MARKS = json.loads((ROOT / "config" / "pass-marks.json").read_text())


def rep(model, **kw):
    r = {"model": model, "prompt_version": "score-v3", "calls": 432, "accuracy": 0.99, "accuracy_ci95": [0.97, 0.999], "hot_recall": 0.99, "hot_precision": 0.99,
         "never_hot_violations": 0, "label_flip_rate": 0.01, "valid_json_rate": 1.0, "guarantees": [{"id": "valid_json", "claim": "Every answer was valid JSON", "count": 432, "of": 432}],
         "usd_per_1000_leads": 5.3, "neurons_per_1000_leads": None}
    r.update(kw)
    return r


class EvalReport(unittest.TestCase):
    def test_all_passed_follows_the_working_model_only(self):
        out = mer.build(rep("claude-code:sonnet"), rep("workers-ai:x", accuracy=0.5), MARKS)
        self.assertTrue(out["all_passed"])
        self.assertFalse(out["demo"]["all_passed"])

    def test_a_failing_working_model_fails(self):
        out = mer.build(rep("claude-code:sonnet", hot_recall=0.5), rep("workers-ai:x"), MARKS)
        self.assertFalse(out["all_passed"])

    def test_numbers_and_guarantee_lines_are_copied_from_the_reports(self):
        out = mer.build(rep("claude-code:sonnet"), rep("workers-ai:x", neurons_per_1000_leads=29457, usd_per_1000_leads=0.32), MARKS)
        self.assertEqual(out["working"]["guarantees"][0]["count"], 432)
        self.assertEqual(out["working"]["accuracy"], 0.99)
        self.assertEqual(out["demo"]["neurons_per_1000_leads"], 29457)
        self.assertEqual(len(out["working"]["marks"]), 6)

    def test_different_prompt_versions_are_refused(self):
        with self.assertRaises(ValueError):
            mer.build(rep("a"), rep("b", prompt_version="score-v2"), MARKS)

    def test_the_demo_model_is_optional(self):
        out = mer.build(rep("claude-code:sonnet"), None, MARKS)
        self.assertTrue(out["all_passed"])
        self.assertIsNone(out["demo"])


if __name__ == "__main__":
    unittest.main()
