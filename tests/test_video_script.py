"""The walkthrough script (video/script.json) keeps D-59: every feature the demo leaves out is shown or said, every caption fits the bar, no shot names a missing feature."""
import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCRIPT = json.loads((ROOT / "video" / "script.json").read_text())
FEATURES = json.loads((ROOT / "features.json").read_text())["features"]
SHOTS = SCRIPT["shots"]


class VideoScript(unittest.TestCase):
    def test_ids_and_images_are_unique_and_the_made_by_is_known(self):
        self.assertEqual(len({s["id"] for s in SHOTS}), len(SHOTS))
        self.assertEqual(len({s["image"] for s in SHOTS}), len(SHOTS))
        self.assertTrue(all(s["made_by"] in ("claude", "control-room") for s in SHOTS))

    def test_a_caption_fits_three_lines_of_the_bar(self):
        self.assertTrue(all(len(s["text"]) <= 200 for s in SHOTS), [s["id"] for s in SHOTS if len(s["text"]) > 200])

    def test_the_narration_spells_ai_for_the_voice_and_says_the_same_words(self):
        for s in SHOTS:
            if "say" in s:
                plain = re.sub(r"\bA I\b", "AI", re.sub(r"\bH T T P\b", "HTTP", s["say"]))
                self.assertEqual(plain, s["text"], s["id"])
            else:
                self.assertIsNone(re.search(r"\bAI\b|\bHTTP\b", s["text"]), s["id"] + ": spell AI as 'A I' and HTTP as 'H T T P' in say")

    def test_every_feature_the_demo_leaves_out_has_a_shot(self):
        shown = {f.strip() for s in SHOTS for f in s.get("feature", "").split(",")}
        left_out = [f["id"] for f in FEATURES if not f["in_demo"]]
        self.assertEqual([f for f in left_out if f not in shown], [])

    def test_every_shot_feature_exists_in_features_json(self):
        ids = {f["id"] for f in FEATURES}
        for s in SHOTS:
            for f in filter(None, (x.strip() for x in s.get("feature", "").split(","))):
                self.assertIn(f, ids, f"{s['id']} names unknown feature {f}")

    def test_the_demo_shot_says_what_the_demo_leaves_out(self):
        demo = next(s for s in SHOTS if s["id"] == "demo")["text"].lower()
        for word in ("hubspot", "slack", "sheet", "email", "nudge", "outage", "leaves out"):
            self.assertIn(word, demo)

    def test_the_length_is_two_to_three_minutes_with_every_shot(self):
        seconds = sum(len((s.get("say") or s["text"]).split()) / 2.75 + 0.5 for s in SHOTS)
        self.assertTrue(120 <= seconds <= 180, seconds)

    def test_a_still_that_exists_is_a_png_and_a_requested_one_is_listed(self):
        requests = (ROOT / "video" / "SHOT-REQUESTS.md").read_text()
        for s in SHOTS:
            name = Path(s["image"]).name
            if s["made_by"] == "control-room":
                self.assertIn(name, requests, name)
            if (ROOT / "video" / s["image"]).exists():
                self.assertEqual((ROOT / "video" / s["image"]).read_bytes()[:8], b"\x89PNG\r\n\x1a\n")


if __name__ == "__main__":
    unittest.main()
