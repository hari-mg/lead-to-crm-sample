"""Runs the Code-node tests of the n8n pack (pack/tools/test_code.mjs, plain Node) as part of the suite, and checks that the four
workflow files are exactly what pack/tools/build_pack.py writes (so a hand edit of a JSON file, or a code change with no rebuild, fails)."""
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PACK_FILES = ("lead-intake.json", "errors.json", "replay-failed-leads.json", "follow-up-nudge.json")


class PackCode(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node"), "node is not installed")
    def test_the_code_node_tests_pass(self):
        r = subprocess.run(["node", str(ROOT / "pack" / "tools" / "test_code.mjs")], capture_output=True, text=True, timeout=120)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("code tests passed", r.stdout)

    def test_the_workflow_files_are_what_the_build_script_writes(self):
        sys.path.insert(0, str(ROOT / "pack" / "tools"))
        import build_pack  # noqa: E402
        built = {"lead-intake.json": build_pack.lead_intake(), "errors.json": build_pack.errors_workflow(), "replay-failed-leads.json": build_pack.replay(), "follow-up-nudge.json": build_pack.nudge()}
        for fname, w in built.items():
            with self.subTest(fname):
                want = json.dumps(w.json(), indent=2, ensure_ascii=False) + "\n"
                self.assertEqual((ROOT / "pack" / fname).read_text(encoding="utf-8"), want, f"pack/{fname} is out of date: run python3 pack/tools/build_pack.py")


class SheetTemplate(unittest.TestCase):
    def test_csv_headers_equal_the_columns_the_workflows_use_and_the_setup_guide(self):
        sys.path.insert(0, str(ROOT / "pack" / "tools"))
        import build_pack
        setup = (ROOT / "pack" / "SETUP.md").read_text(encoding="utf-8")
        for tab, cols in (("Leads", build_pack.LEADS_COLS), ("Failed leads", build_pack.FAILED_COLS)):
            csv = (ROOT / "pack" / "sheet-template" / f"{tab}.csv").read_text(encoding="utf-8").strip().split(",")
            self.assertEqual(csv, cols, f"pack/sheet-template/{tab}.csv differs from the columns in build_pack.py")
            self.assertIn("\t".join(cols), setup, f"the {tab} header line in SETUP.md differs from build_pack.py")


if __name__ == "__main__":
    unittest.main()
