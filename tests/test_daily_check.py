"""The daily check (SPEC 6.9): the workflow file and the script it runs. Written before either exists (red first).
The script is run against a stand-in health server; no test reaches Cloudflare or GitHub."""
import json
import os
import re
import subprocess
import threading
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WORKFLOW = ROOT / ".github" / "workflows" / "daily-check.yml"
SCRIPT = ROOT / "scripts" / "daily-check.mjs"
KEY = "test-check-key-not-real-0123456789"

GOOD = {"status": "ok", "database": True, "fallback_in_use": False, "last_model_error": None, "last_success_at": "2026-12-17T01:37:10.000Z",
        "budget_used": 3.2, "budget_cap": 1470, "check_used": 17.0, "check_reserve": 30, "writes_today": 44, "write_ceiling": 5000,
        "write_ceiling_reached": False, "checked_at": "2026-12-17T01:37:12.000Z", "check": {"ok": True, "score": "hot", "model_id": "workers-ai:@cf/openai/gpt-oss-20b"}}


def serve(status, body, seen):
    class H(BaseHTTPRequestHandler):
        def do_GET(self):
            seen.append({"path": self.path, "key": self.headers.get("x-check-key")})
            raw = json.dumps(body).encode()
            self.send_response(status); self.send_header("content-type", "application/json"); self.send_header("content-length", str(len(raw))); self.end_headers()
            self.wfile.write(raw)
        def log_message(self, *a): pass
    srv = HTTPServer(("127.0.0.1", 0), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


def run(status=200, body=GOOD, args=(), url=None, key=KEY):
    seen = []
    srv = serve(status, body, seen)
    try:
        env = {**os.environ, "DEMO_URL": url or f"http://127.0.0.1:{srv.server_port}", "CHECK_KEY": key}
        r = subprocess.run(["node", str(SCRIPT), *args], capture_output=True, text=True, env=env, timeout=60)
    finally:
        srv.shutdown()
    return r, seen


@unittest.skipIf((ROOT / "PUBLIC-COPY.txt").exists(), "needs a file the public copy leaves out (see PUBLIC-COPY.txt)")
class Workflow(unittest.TestCase):
    text = WORKFLOW.read_text(encoding="utf-8") if WORKFLOW.exists() else ""

    def test_file_exists(self):
        self.assertTrue(WORKFLOW.exists(), "no .github/workflows/daily-check.yml")

    def test_runs_daily_at_an_odd_minute_away_from_the_hour_and_from_sample_1(self):
        m = re.search(r"cron:\s*'(\d+) (\d+) \* \* \*'", self.text)
        self.assertTrue(m, "no daily cron line")
        minute, hour = int(m.group(1)), int(m.group(2))
        self.assertEqual(minute % 2, 1, "minute must be odd")
        self.assertNotIn(minute, (0, 17), "not on the hour, not sample 1's minute")
        self.assertNotEqual((minute, hour), (17, 4))

    def test_can_be_failed_on_purpose_by_hand(self):
        self.assertIn("workflow_dispatch", self.text)
        self.assertIn("fail_on_purpose", self.text)
        self.assertIn("--fail-on-purpose", self.text)

    def test_calls_the_pinned_address_with_the_repo_secret_and_nothing_else_secret(self):
        self.assertIn("DEMO_URL: https://lead-to-crm.hariharanmohan.com", self.text)
        self.assertIn("${{ secrets.CHECK_KEY }}", self.text)
        self.assertEqual(sorted(set(re.findall(r"secrets\.(\w+)", self.text))), ["CHECK_KEY"])
        self.assertIn("node scripts/daily-check.mjs", self.text)

    def test_least_privilege_and_a_time_limit(self):
        self.assertRegex(self.text, r"permissions:\s*\n\s+contents: read")
        self.assertRegex(self.text, r"timeout-minutes: \d+")


class Script(unittest.TestCase):
    def test_a_good_report_passes_and_the_key_goes_in_the_header_only(self):
        r, seen = run()
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertEqual(seen, [{"path": "/api/health", "key": KEY}])
        self.assertNotIn(KEY, r.stdout + r.stderr)
        self.assertIn("hot", r.stdout)

    def test_status_problem_fails_and_names_the_stored_model_error(self):
        body = {**GOOD, "status": "problem", "last_model_error": {"kind": "quota", "at": "2026-12-17T01:00:00Z", "model": "workers-ai:x", "detail": "AiError: 4006: used up"}}
        r, _ = run(body=body)
        self.assertEqual(r.returncode, 1)
        self.assertIn("quota", r.stdout + r.stderr)
        self.assertNotIn(KEY, r.stdout + r.stderr)

    def test_a_check_lead_that_did_not_score_fails_with_its_reason(self):
        r, _ = run(body={**GOOD, "status": "problem", "check": {"ok": False, "error": "quota"}})
        self.assertEqual(r.returncode, 1)
        self.assertIn("did not score", r.stdout + r.stderr)

    def test_no_check_result_means_the_key_was_not_accepted_and_fails(self):
        body = {k: v for k, v in GOOD.items() if k != "check"}
        r, _ = run(body=body)
        self.assertEqual(r.returncode, 1)
        self.assertIn("check key", r.stdout + r.stderr)

    def test_fallback_in_use_fails_even_when_the_lead_scored(self):
        r, _ = run(body={**GOOD, "fallback_in_use": True})
        self.assertEqual(r.returncode, 1)
        self.assertIn("standby", r.stdout + r.stderr)

    def test_write_ceiling_reached_fails(self):
        r, _ = run(body={**GOOD, "write_ceiling_reached": True})
        self.assertEqual(r.returncode, 1)
        self.assertIn("write ceiling", r.stdout + r.stderr)

    def test_an_http_error_fails(self):
        r, _ = run(status=503, body={"status": "problem", "database": False})
        self.assertEqual(r.returncode, 1)
        self.assertIn("503", r.stdout + r.stderr)

    def test_an_unreachable_address_fails(self):
        r, _ = run(url="http://127.0.0.1:9")
        self.assertEqual(r.returncode, 1)

    def test_a_missing_key_or_address_fails_before_any_request(self):
        r, seen = run(key="")
        self.assertEqual(r.returncode, 1)
        self.assertEqual(seen, [])

    def test_fail_on_purpose_fails_without_calling_the_demo(self):
        r, seen = run(args=["--fail-on-purpose"])
        self.assertEqual(r.returncode, 1)
        self.assertIn("on purpose", r.stdout + r.stderr)
        self.assertEqual(seen, [])


if __name__ == "__main__":
    unittest.main()
