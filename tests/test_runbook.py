"""RUNBOOK.md (SPEC 6.9, Fix row): an entry per alert, the no-automatic-fallback decision stated, and no secret or id in it."""
import re
import unittest
from pathlib import Path

PATH = Path(__file__).resolve().parent.parent / "RUNBOOK.md"
TEXT = PATH.read_text(encoding="utf-8") if PATH.exists() else ""
HEADINGS = [l[3:].strip().lower() for l in TEXT.splitlines() if l.startswith("## ")]


class Runbook(unittest.TestCase):
    def test_exists(self):
        self.assertTrue(PATH.exists())

    def test_an_entry_for_each_alert_in_the_spec(self):
        for word in ("model retired", "budget used up", "turnstile", "d1", "cloudflare account", "check key"):
            self.assertTrue(any(word in h for h in HEADINGS), f"no '## ...{word}...' entry; have {HEADINGS}")

    def test_says_there_is_no_automatic_fallback_model(self):
        self.assertRegex(TEXT.lower(), r"no automatic fallback")
        self.assertIn("needs review", TEXT.lower())

    def test_every_command_names_its_folder_or_is_a_gh_command(self):
        for block in re.findall(r"```bash\n(.*?)```", TEXT, re.S):
            first = block.strip().splitlines()[0]
            self.assertTrue(first.startswith("cd /Users/hariharan/Freelance/samples/lead-to-crm") or first.startswith("gh "), first)

    def test_no_account_id_secret_value_or_key_in_it(self):
        self.assertIsNone(re.search(r"\b[0-9a-f]{32}\b", TEXT), "a 32-hex id (account id or key) is in the runbook")
        self.assertNotRegex(TEXT, r"0x4AAAA\w{10,}")


if __name__ == "__main__":
    unittest.main()
