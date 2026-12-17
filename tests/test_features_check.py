"""Tests for the features check: good setup passes, each planted fault fails; then the real repo (fails until built)."""
import copy
import json
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import features_check  # noqa: E402
import gen_features  # noqa: E402

DATA = {"features": [
    {"id": "scoring", "name": "Scoring", "benefit": "Call the best first.", "in_demo": True,
     "shown": {"screenshot": "docs/shots/a.png", "video_seconds": None}, "not_in_demo_line": None, "tests": ["twin.scoring", "eval.pass-marks"]},
    {"id": "slack", "name": "Slack", "benefit": "Hot leads reach the owner.", "in_demo": False,
     "shown": {"screenshot": "docs/shots/b.png", "video_seconds": None},
     "not_in_demo_line": "Not in this demo: a real Slack. In the pack the alert goes to your channel.", "tests": ["scenario.new-hot"]},
]}
REPORTS = {
    "twin": {"testResults": [{"assertionResults": [{"fullName": "x [twin.scoring] stores the score", "status": "passed"}]}]},
    "scenarios": {"scenarios": [{"id": "new-hot", "status": "passed"}]},
    "eval": {"all_passed": True},
    "pack": {"ok": True},
}


def make_root(tmp):
    root = Path(tmp)
    (root / "docs" / "shots").mkdir(parents=True)
    (root / "twin" / "public").mkdir(parents=True)
    (root / "twin" / "src").mkdir(parents=True)
    for f in ("a.png", "b.png"):
        (root / "docs" / "shots" / f).write_bytes(b"png")
    for rel, text in gen_features.render_all(DATA).items():
        (root / rel).write_text(text, encoding="utf-8")
    (root / "twin" / "public" / "index.html").write_text(f"<html><body><p>{features_check.MARK}</p></body></html>", encoding="utf-8")
    (root / "features.json").write_text(json.dumps(DATA), encoding="utf-8")
    return root


class Planted(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        self.root = make_root(self.tmp)

    def tearDown(self):
        shutil.rmtree(self.tmp)

    def all_problems(self, data=None, reports=None):
        data = data or DATA
        return (features_check.check_features(data, reports or REPORTS, self.root)
                + features_check.check_pages(self.root) + features_check.check_generated(self.root))

    def test_good_setup_passes(self):
        self.assertEqual(self.all_problems(), [])

    def test_removing_a_test_name_makes_it_fail(self):
        data = copy.deepcopy(DATA)
        data["features"][0]["tests"] = []
        self.assertTrue(any("names no test" in p for p in self.all_problems(data)))

    def test_a_test_missing_from_the_reports_fails(self):
        rep = copy.deepcopy(REPORTS)
        rep["scenarios"]["scenarios"] = []
        self.assertTrue(any("scenario.new-hot is missing" in p for p in self.all_problems(reports=rep)))

    def test_a_failed_test_fails_the_check(self):
        rep = copy.deepcopy(REPORTS)
        rep["twin"]["testResults"][0]["assertionResults"][0]["status"] = "failed"
        self.assertTrue(any("twin.scoring is failed" in p for p in self.all_problems(reports=rep)))
        rep = copy.deepcopy(REPORTS)
        rep["eval"] = {"all_passed": False}
        self.assertTrue(any("eval.pass-marks is failed" in p for p in self.all_problems(reports=rep)))

    def test_no_reports_at_all_fails_every_feature(self):
        empty = {"twin": None, "scenarios": None, "eval": None, "pack": None}
        self.assertGreaterEqual(len(self.all_problems(reports=empty)), 3)

    def test_unknown_tag_fails(self):
        data = copy.deepcopy(DATA)
        data["features"][0]["tests"] = ["twin.no-such-thing"]
        self.assertTrue(any("is missing" in p for p in self.all_problems(data)))

    def test_missing_not_in_demo_line_fails(self):
        data = copy.deepcopy(DATA)
        data["features"][1]["not_in_demo_line"] = "Sorry."
        self.assertTrue(any("Not in this demo" in p for p in features_check.check_features(data, REPORTS, self.root)))

    def test_missing_screenshot_fails(self):
        (self.root / "docs" / "shots" / "b.png").unlink()
        self.assertTrue(any("no screenshot" in p for p in self.all_problems()))
        data = copy.deepcopy(DATA)
        data["features"][1]["shown"]["video_seconds"] = 42  # a video time is an accepted alternative
        self.assertEqual(features_check.check_features(data, REPORTS, self.root), [])

    def test_page_without_the_mark_fails(self):
        (self.root / "twin" / "public" / "index.html").write_text("<html>hello</html>", encoding="utf-8")
        self.assertTrue(any("lacks" in p for p in self.all_problems()))

    def test_email_or_phone_on_a_page_fails(self):
        p = self.root / "twin" / "public" / "index.html"
        p.write_text(f"<html>{features_check.MARK} write to hari@example.com</html>", encoding="utf-8")
        self.assertTrue(any("email address" in x for x in self.all_problems()))
        p.write_text(f"<html>{features_check.MARK} call +65 9123 4567</html>", encoding="utf-8")
        self.assertTrue(any("phone number" in x for x in self.all_problems()))

    def test_edited_generated_text_fails(self):
        p = self.root / "docs" / "case-study-features.md"
        p.write_text(p.read_text() + "\n## Instant magic\nComing soon.\n", encoding="utf-8")
        self.assertTrue(any("differs from what features.json generates" in x for x in self.all_problems()))

    def test_missing_page_fails(self):
        (self.root / "twin" / "public" / "index.html").unlink()
        self.assertTrue(any("does not exist" in x for x in self.all_problems()))


@unittest.skipIf((ROOT / "PUBLIC-COPY.txt").exists(), "needs a file the public copy leaves out (see PUBLIC-COPY.txt)")
class RealRepo(unittest.TestCase):
    """Fail until the pack, the twin and their test reports exist."""

    def test_real_features_have_passing_tests_in_real_reports(self):
        data = json.loads((ROOT / "features.json").read_text(encoding="utf-8"))
        self.assertEqual(features_check.check_features(data, features_check.load_reports(ROOT), ROOT), [])

    def test_every_real_feature_names_a_test_and_a_line(self):
        data = json.loads((ROOT / "features.json").read_text(encoding="utf-8"))
        for f in data["features"]:
            self.assertTrue(f["tests"], f["id"])
            if not f["in_demo"]:
                self.assertTrue(f["not_in_demo_line"].startswith("Not in this demo:"), f["id"])

    def test_real_pages_pass(self):
        self.assertEqual(features_check.check_pages(ROOT) + features_check.check_generated(ROOT), [])


if __name__ == "__main__":
    unittest.main()
