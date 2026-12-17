"""The Worker's config is ready for the first deploy (HANDOFF Next 3): no placeholder left, the pins are the real ones, and nothing
local-only (the fake bot check) is set. Reads twin/wrangler.jsonc as text (it has comments)."""
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TEXT = (ROOT / "twin" / "wrangler.jsonc").read_text(encoding="utf-8")
CODE = "\n".join(line for line in TEXT.splitlines() if not line.lstrip().startswith("//"))


def value(name):
    m = re.search(rf'"{name}"\s*:\s*"([^"]*)"', CODE)
    return m.group(1) if m else None


class DeployConfig(unittest.TestCase):
    def test_account_is_pinned(self):
        self.assertRegex(value("account_id") or "", r"^[0-9a-f]{32}$")

    def test_database_id_is_a_real_uuid_not_the_placeholder(self):
        got = value("database_id") or ""
        self.assertRegex(got, r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
        self.assertNotEqual(got, "00000000-0000-0000-0000-000000000000")
        self.assertEqual(value("database_name"), "tallpine-lead-twin")

    def test_models_are_set_and_the_standby_is_the_primary_again(self):
        self.assertEqual(value("CHAT_PROVIDER"), "workers-ai")
        self.assertEqual(value("CHAT_MODEL"), "@cf/openai/gpt-oss-20b")
        self.assertEqual(value("CHAT_STANDBY_MODEL"), value("CHAT_MODEL"))  # decision, Hari 2026-12-16: no second model passes the screening

    def test_turnstile_site_key_is_set_and_the_fake_check_is_not(self):
        self.assertRegex(value("TURNSTILE_SITE_KEY") or "", r"^0x4[A-Za-z0-9_-]{15,}$")
        self.assertNotIn("TURNSTILE_MODE", CODE)

    def test_it_answers_only_on_the_chosen_subdomain(self):
        self.assertRegex(CODE, r'"pattern"\s*:\s*"lead-to-crm\.hariharanmohan\.com"')
        self.assertRegex(CODE, r'"custom_domain"\s*:\s*true')
        self.assertRegex(CODE, r'"workers_dev"\s*:\s*false')
        self.assertRegex(CODE, r'"preview_urls"\s*:\s*false')

    def test_no_cron_trigger_and_no_secret_in_the_file(self):
        self.assertNotIn('"triggers"', CODE)
        self.assertNotIn("TURNSTILE_SECRET", CODE)
        self.assertNotIn("CHECK_KEY", CODE)
        self.assertNotIn("VISITOR_KEY_SECRET", CODE)


class LocalDevKeepsItsOrigin(unittest.TestCase):
    """With a custom-domain route in the config, `wrangler dev` makes request.url carry the route's host, and the fake bot check
    (which only passes on localhost, on purpose) then refuses every lead: found by the release check on 2026-12-16."""
    FLAG = "--infer-origin-from-routes"

    def test_every_local_start_command_keeps_the_local_origin(self):
        for rel in ("scripts/release-check.mjs", "twin/.dev.vars.example", "twin/e2e/ui.test.mjs", "twin/package.json"):
            text = (ROOT / rel).read_text(encoding="utf-8")
            self.assertIn(self.FLAG, text, f"{rel} starts wrangler dev without {self.FLAG} false")


if __name__ == "__main__":
    unittest.main()
