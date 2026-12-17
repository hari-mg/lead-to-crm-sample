import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import merge_scenario_runs as m  # noqa: E402

DOC = {"scenarios": [{"id": "a", "title": "A"}, {"id": "b", "title": "B"}], "procedures": []}


def run(**rows):
    return {"scenarios": [dict({"id": k, "title": k.upper(), "checked": ["http_status"], "failures": []}, **v) for k, v in rows.items()]}


class Merge(unittest.TestCase):
    def merged(self, runs, obs):
        return {r["id"]: r for r in m.merge(runs, obs, DOC, Path(tempfile.mkdtemp()))}

    def test_not_run_parts_read_by_a_person_make_it_passed(self):
        r = self.merged([run(a={"status": "not_run", "unchecked": ["hubspot", "sheet"]})], {"a": {"passed": True, "read": ["hubspot", "sheet"], "read_by": "me"}})
        self.assertEqual(r["a"]["status"], "passed")

    def test_a_part_nobody_read_keeps_it_not_run(self):
        r = self.merged([run(a={"status": "not_run", "unchecked": ["hubspot", "slack"]})], {"a": {"passed": True, "read": ["hubspot"]}})
        self.assertEqual(r["a"]["status"], "not_run")

    def test_a_script_failure_always_wins(self):
        r = self.merged([run(a={"status": "failed", "unchecked": [], "failures": ["HTTP 500"]})], {"a": {"passed": True, "read": []}})
        self.assertEqual(r["a"]["status"], "failed")

    def test_a_not_run_row_with_script_failures_is_not_passed_by_an_observation(self):
        r = self.merged([run(a={"status": "not_run", "unchecked": ["sheet"], "failures": ["mailpit has 0"]})], {"a": {"passed": True, "read": ["sheet"]}})
        self.assertNotEqual(r["a"]["status"], "passed")

    def test_no_run_means_not_run_and_the_later_file_replaces_the_earlier(self):
        r = self.merged([run(a={"status": "failed", "unchecked": [], "failures": ["x"]}), run(a={"status": "passed", "unchecked": []})], {})
        self.assertEqual(r["a"]["status"], "passed")
        self.assertEqual(r["b"]["status"], "not_run")

    def test_a_person_reading_a_wrong_result_fails_it(self):
        r = self.merged([run(a={"status": "not_run", "unchecked": ["sheet"]})], {"a": {"passed": False, "read": ["sheet"], "notes": "two rows"}})
        self.assertEqual(r["a"]["status"], "failed")


if __name__ == "__main__":
    unittest.main()
