import json
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

# Hari, 2026-12-16, for the site's public repo: "No licence". Asked again 2026-12-17 ("Did I not already say not to license MIT?"), the same
# choice is applied to this sample's public repo: no LICENSE file, all rights reserved in the README, "UNLICENSED" in the package files.


class NoLicence(unittest.TestCase):
    def test_no_licence_file_is_in_the_repo(self):
        found = [p.name for p in ROOT.iterdir() if p.name.upper().startswith(("LICENSE", "LICENCE", "COPYING"))]
        self.assertEqual(found, [])

    def test_both_package_files_say_unlicensed(self):
        for rel in ["package.json", "twin/package.json"]:
            with self.subTest(rel):
                self.assertEqual(json.loads((ROOT / rel).read_text())["license"], "UNLICENSED")

    def test_the_readme_says_all_rights_are_reserved_and_names_what_a_reader_may_do_and_the_font_licence(self):
        text = (ROOT / "README.md").read_text(encoding="utf-8")
        self.assertIn("## Licence", text)
        self.assertIn("All rights reserved", text)
        self.assertIn("read the code", text)
        self.assertIn("view it and fork it on GitHub", text)  # GitHub's own terms give every user this on a public repo; the README must not claim less
        self.assertIn("Overpass", text)
        self.assertIn("twin/public/fonts/NOTICE.txt", text)
        self.assertNotRegex(text, r"\bMIT\b|Apache")

    def test_the_font_notice_the_readme_points_to_exists(self):
        self.assertTrue((ROOT / "twin/public/fonts/NOTICE.txt").is_file())

    def test_the_readme_does_not_invite_reuse_that_the_missing_licence_does_not_allow(self):
        text = (ROOT / "README.md").read_text(encoding="utf-8")
        self.assertNotIn("Using it for your own business", text)


if __name__ == "__main__":
    unittest.main()
