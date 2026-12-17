"""Tests for the scenario script: the scenario file covers every scenario tag the features file names, and the runner
reports pass, fail and not_run honestly (against a fake webhook and fake probes; no real service)."""
import json
import sys
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import run_scenarios as rs  # noqa: E402

DOC = json.loads((ROOT / "scenarios" / "scenarios.json").read_text())
LEADS = [json.loads(l) for l in (ROOT / "eval" / "leads.jsonl").read_text(encoding="utf-8").splitlines() if l.strip()]
SECRET = "test-secret"


class FakeWebhook(BaseHTTPRequestHandler):
    seen = []

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        FakeWebhook.seen.append(body)
        if self.headers.get("X-Webhook-Secret") != SECRET:
            code, msg = 401, "unauthorised"
        elif not body.get("email"):
            code, msg = 400, '{"errors":{"email":"Enter your work email"}}'
        else:
            code, msg = 202, '{"ok":true}'
        self.send_response(code)
        self.end_headers()
        self.wfile.write(msg.encode())

    def log_message(self, *a):
        pass


class FakeProbes(rs.Probes):
    def __init__(self, hubspot=1, sheet=1, slack=0, mailpit=1):
        super().__init__()
        self.v = dict(hubspot=hubspot, sheet=sheet, slack=slack, mailpit=mailpit)

    def mailpit_messages(self, to): return self.v["mailpit"]
    def hubspot_contacts(self, email): return self.v["hubspot"]
    def sheet_rows(self, email): return self.v["sheet"]
    def slack_alerts(self, since, owner=None): return self.v["slack"]


class Base(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), FakeWebhook)
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()
        cls.url = f"http://127.0.0.1:{cls.server.server_address[1]}/webhook/lead-intake"

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()

    def ctx(self, probes=None, **over):
        c = {"webhook": self.url, "secret": SECRET, "leads": LEADS, "probes": probes or rs.Probes(), "run_id": "t1", "results": {}, "allow_setup": False, "started": "now"}
        c.update(over)
        return c

    def scn(self, sid):
        return next(s for s in DOC["scenarios"] if s["id"] == sid)


class ScenarioFile(unittest.TestCase):
    def test_every_scenario_tag_in_features_json_exists(self):
        feats = json.loads((ROOT / "features.json").read_text(encoding="utf-8"))["features"]
        tags = {t.split(".", 1)[1] for f in feats for t in f["tests"] if t.startswith("scenario.")}
        have = {s["id"] for s in DOC["scenarios"]} | {p["id"] for p in DOC["procedures"]}
        self.assertEqual(tags - have, set())

    def test_every_scenario_names_its_expectations_and_finds_a_lead(self):
        for s in DOC["scenarios"]:
            self.assertTrue(s["expect"], s["id"])
            if s.get("lead"):
                self.assertTrue(rs.resolve_lead(s["lead"], LEADS, "x"), s["id"])

    def test_scenario_spec_matches_sections_6_8(self):
        ids = {s["id"] for s in DOC["scenarios"]}
        for needed in ("new-hot", "new-warm", "new-cold", "same-email-other-case", "missing-email", "spam", "ai-down", "hubspot-token-wrong", "replay", "double-submit", "mailpit-email", "nudge"):
            self.assertIn(needed, ids)
        self.assertEqual({p["id"] for p in DOC["procedures"]}, {"agreement", "swap", "clean-import"})

    def test_resolved_emails_are_unique_per_run(self):
        plain = rs.resolve_lead(self.scn_lead(), LEADS, "run1")
        fixed = rs.resolve_lead(self.scn_lead(), LEADS, "run1", ".com")
        self.assertTrue(plain["email"].endswith(".example") and fixed["email"] == plain["email"] + ".com")
        a = rs.resolve_lead(self.scn_lead(), LEADS, "run1")
        b = rs.resolve_lead(self.scn_lead(), LEADS, "run2")
        self.assertNotEqual(a["email"], b["email"])

    def scn_lead(self):
        return DOC["scenarios"][0]["lead"]


class Runner(Base):
    def test_all_expectations_checked_and_held_is_passed(self):
        row = rs.run_scenario(self.scn("new-warm"), self.ctx(FakeProbes(hubspot=1, sheet=1, slack=0, mailpit=1)))
        self.assertEqual(row["status"], "passed", row)

    def test_a_wrong_http_status_is_failed(self):
        scn = dict(self.scn("new-warm"))
        scn["expect"] = dict(scn["expect"], http_status=[400])
        row = rs.run_scenario(scn, self.ctx(FakeProbes()))
        self.assertEqual(row["status"], "failed")
        self.assertTrue(any("HTTP 202" in f for f in row["failures"]))

    def test_a_wrong_count_in_a_service_is_failed(self):
        row = rs.run_scenario(self.scn("new-warm"), self.ctx(FakeProbes(hubspot=2)))
        self.assertEqual(row["status"], "failed")
        self.assertTrue(any("HubSpot has 2" in f for f in row["failures"]))

    def test_with_no_services_to_read_nothing_is_ever_passed(self):
        for s in DOC["scenarios"]:
            row = rs.run_scenario(s, self.ctx())
            self.assertNotEqual(row["status"], "passed", s["id"])

    def test_missing_email_is_refused_with_400_and_names_the_field(self):
        scn = self.scn("missing-email")
        row = rs.run_scenario(scn, self.ctx(FakeProbes(hubspot=0, sheet=0)))
        self.assertEqual(row["status"], "passed", row)

    def test_wrong_secret_is_refused(self):
        row = rs.run_scenario(self.scn("wrong-secret"), self.ctx(FakeProbes(hubspot=0, sheet=0)))
        self.assertEqual(row["status"], "passed", row)

    def test_a_webhook_that_accepts_a_missing_email_is_caught(self):
        scn = dict(self.scn("missing-email"), lead={"from_set": {"label": "warm", "country": "Kenya"}})  # drop removed: email present, so 202
        row = rs.run_scenario(scn, self.ctx(FakeProbes(hubspot=0, sheet=0)))
        self.assertEqual(row["status"], "failed")

    def test_double_submit_sends_two_requests_at_once(self):
        FakeWebhook.seen.clear()
        rs.run_scenario(self.scn("double-submit"), self.ctx(FakeProbes(hubspot=1, sheet=1)))
        self.assertEqual(len(FakeWebhook.seen), 2)
        self.assertEqual(FakeWebhook.seen[0]["email"], FakeWebhook.seen[1]["email"])

    def test_same_email_other_case_sends_a_second_submit_in_capitals(self):
        FakeWebhook.seen.clear()
        rs.run_scenario(self.scn("same-email-other-case"), self.ctx(FakeProbes(hubspot=1, sheet=1)))
        self.assertEqual(len(FakeWebhook.seen), 2)
        self.assertEqual(FakeWebhook.seen[0]["email"].upper(), FakeWebhook.seen[1]["email"])

    def test_a_webhook_that_never_answers_is_a_failed_scenario_not_a_crash(self):
        import socket
        slow = socket.socket()
        slow.bind(("127.0.0.1", 0))
        slow.listen(5)  # accepts connections at the OS level and never answers
        old = rs.POST_TIMEOUT_SECONDS
        rs.POST_TIMEOUT_SECONDS = 0.5
        try:
            ctx = self.ctx(FakeProbes(), webhook=f"http://127.0.0.1:{slow.getsockname()[1]}/webhook/lead-intake")
            for sid in ("new-warm", "double-submit", "missing-email"):
                row = rs.run_scenario(self.scn(sid), dict(ctx))
                self.assertEqual(row["status"], "failed", (sid, row))
                self.assertTrue(any("timeout" in f for f in row["failures"]), (sid, row["failures"]))
        finally:
            rs.POST_TIMEOUT_SECONDS = old
            slow.close()

    def test_a_refused_connection_is_a_failed_scenario_not_a_crash(self):
        import socket
        s_ = socket.socket()
        s_.bind(("127.0.0.1", 0))
        port = s_.getsockname()[1]
        s_.close()  # nothing listens on this port now
        row = rs.run_scenario(self.scn("new-warm"), self.ctx(FakeProbes(), webhook=f"http://127.0.0.1:{port}/webhook/lead-intake"))
        self.assertEqual(row["status"], "failed", row)
        self.assertTrue(any("could not reach" in f for f in row["failures"]), row["failures"])

    def test_a_timeout_does_not_stop_the_other_scenarios(self):
        slow = __import__("socket").socket()
        slow.bind(("127.0.0.1", 0))
        slow.listen(5)
        old = rs.POST_TIMEOUT_SECONDS
        rs.POST_TIMEOUT_SECONDS = 0.3
        try:
            doc = {"scenarios": [self.scn("new-warm"), self.scn("missing-email")]}
            rows = rs.run_all(doc, self.ctx(FakeProbes(), webhook=f"http://127.0.0.1:{slow.getsockname()[1]}/x"))
            self.assertEqual([r["status"] for r in rows], ["failed", "failed"])
        finally:
            rs.POST_TIMEOUT_SECONDS = old
            slow.close()

    def test_scenarios_that_need_a_broken_service_are_not_run_without_the_flag(self):
        row = rs.run_scenario(self.scn("ai-down"), self.ctx(FakeProbes()))
        self.assertEqual(row["status"], "not_run")

    def test_a_dependent_scenario_waits_for_its_dependency(self):
        row = rs.run_scenario(self.scn("replay"), self.ctx(FakeProbes(), allow_setup=True))
        self.assertEqual(row["status"], "not_run")

    def test_procedures_need_their_result_file(self):
        with tempfile.TemporaryDirectory() as d:
            proc = DOC["procedures"][0]
            self.assertEqual(rs.run_procedure(proc, Path(d))["status"], "not_run")
            (Path(d) / "reports" / "procedures").mkdir(parents=True)
            (Path(d) / proc["result_file"]).write_text('{"passed": true}')
            self.assertEqual(rs.run_procedure(proc, Path(d))["status"], "passed")
            (Path(d) / proc["result_file"]).write_text('{"passed": false}')
            self.assertEqual(rs.run_procedure(proc, Path(d))["status"], "failed")

    def test_mailpit_probe_reads_the_message_count(self):
        # the real probe is exercised against Mailpit in the build; here only the not-configured behaviour
        self.assertIsNone(rs.Probes().mailpit_messages("a@b.example"))


@unittest.skipIf((ROOT / "PUBLIC-COPY.txt").exists(), "needs a file the public copy leaves out (see PUBLIC-COPY.txt)")
class RealRun(unittest.TestCase):
    def test_the_real_scenario_run_report_exists_and_every_scenario_passed(self):
        path = ROOT / "reports" / "scenario-run.json"
        self.assertTrue(path.exists(), "reports/scenario-run.json does not exist: the scenarios have not been run against the real pack")
        report = json.loads(path.read_text())
        bad = [s["id"] for s in report["scenarios"] if s["status"] != "passed"]
        self.assertEqual(bad, [])


if __name__ == "__main__":
    unittest.main()
