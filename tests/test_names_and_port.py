"""Two copy checks, from this sample's own lessons (CLAUDE.md, 2026-12-13): names are diffed against their source.

1. The board's words come from SPEC section 5's names table (basics row O: "test reads both").
2. The model port copies sample 1's ChatModel as written: each identifier is grepped in both files.
"""
import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DOCQA = Path.home() / "Freelance" / "samples" / "doc-qa" / "SPEC.md"


def section(text, start, end):
    i = text.index(start)
    j = text.index(end, i + 1)
    return text[i:j]


@unittest.skipIf((ROOT / "PUBLIC-COPY.txt").exists(), "needs a file the public copy leaves out (see PUBLIC-COPY.txt)")
class Names(unittest.TestCase):
    def spec_names(self):
        sec = section((ROOT / "SPEC.md").read_text(encoding="utf-8"), "## 5. Core objects", "## 6. Detail")
        return sec

    def test_board_labels_file_exists_and_matches_the_names_table(self):
        path = ROOT / "twin" / "src" / "labels.json"
        self.assertTrue(path.exists(), "twin/src/labels.json is not built yet")
        labels = json.loads(path.read_text(encoding="utf-8"))
        sec = self.spec_names()
        for key, value in labels.items():
            self.assertIn(value, sec, f"label {key}={value!r} is not in SPEC section 5")
        needed = {"Lead", "Hot", "Warm", "Cold", "Needs review", "Spam", "Reason", "Owner", "Source", "Updated existing lead", "Step", "Alert"}
        self.assertTrue(needed <= set(labels.values()), f"labels missing: {needed - set(labels.values())}")

    def test_the_names_table_still_has_the_words_the_test_relies_on(self):
        sec = self.spec_names()
        for word in ("Lead", "Hot, Warm, Cold", "Needs review", "Spam", "Reason", "Owner", "Source", "Updated existing lead", "Step", "Alert"):
            self.assertIn(word, sec)


class Port(unittest.TestCase):
    IDENTIFIERS = ["id", "chat", "system", "messages", "maxOutputTokens", "temperature", "jsonSchema", "text", "usage",
                   "inputTokens", "outputTokens", "latencyMs", "ModelGone", "QuotaExceeded", "Timeout", "BadOutput",
                   "CHAT_PROVIDER", "CHAT_MODEL", "CHAT_STANDBY_MODEL"]

    def test_every_identifier_is_in_sample_1s_section_8(self):
        sec = section(DOCQA.read_text(encoding="utf-8"), "## 8. The model interface", "## 9. Budget")
        for ident in self.IDENTIFIERS:
            self.assertRegex(sec, rf"\b{ident}\b", f"{ident} is not in doc-qa SPEC section 8 (the list here is wrong)")
        self.assertIn("readonly id", sec)

    def test_every_identifier_is_in_the_twins_port(self):
        path = ROOT / "twin" / "src" / "ports" / "model.ts"
        self.assertTrue(path.exists(), "twin/src/ports/model.ts is not built yet")
        text = path.read_text(encoding="utf-8")
        self.assertIn("readonly id", text)
        for ident in [i for i in self.IDENTIFIERS if not i.startswith("CHAT_")]:
            self.assertRegex(text, rf"\b{ident}\b", f"{ident} is missing from the twin's port")

    def test_env_names_are_in_wrangler_and_the_renamed_one_is_not(self):
        text = (ROOT / "twin" / "wrangler.jsonc").read_text(encoding="utf-8")
        for name in ("CHAT_PROVIDER", "CHAT_MODEL", "CHAT_STANDBY_MODEL"):
            self.assertIn(name, text)
        self.assertNotIn("CHAT_FALLBACK_MODEL", text)  # the draft's miscopy of sample 1's name

    def test_the_pages_copies_equal_the_sources(self):
        """The page loads its own copies of two files; they must never drift from src/ (regenerate with scripts/gen_features.py)."""
        for name in ("labels.json", "not-in-demo.json"):
            src = json.loads((ROOT / "twin" / "src" / name).read_text(encoding="utf-8"))
            page = json.loads((ROOT / "twin" / "public" / name).read_text(encoding="utf-8"))
            self.assertEqual(src, page, f"twin/public/{name} differs from twin/src/{name}")


if __name__ == "__main__":
    unittest.main()
