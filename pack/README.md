# Lead-to-CRM workflow pack

Sample project, made-up data. Tallpine Studio is a fictional agency. This is a working sample, not client work.

Four n8n workflows that take a website lead from a form to a scored HubSpot contact, a Google Sheet row, a Slack alert and a confirmation email, and that recover when a step fails.

| File | What it does |
| --- | --- |
| `lead-intake.json` | Webhook, checks, AI score, spam and duplicate checks, HubSpot, Google Sheet (each write retried 3 times by a small loop), Slack alert for Hot leads, confirmation email; it answers `saved`, `invalid`, `held` or `not_saved` |
| `errors.json` | Last-resort Slack alert when a Lead intake run fails |
| `replay-failed-leads.json` | Re-runs only the steps a failed lead has not done yet; skips a lead the Leads tab already shows as `done` |
| `follow-up-nudge.json` | Nudges the owner of a Hot lead with no recorded contact after 48 hours |

Start with `SETUP.md`. It covers import, credentials, the three HubSpot properties, the sheet, the AI model setting, webhook security, and the scenario run.

## Credentials the nodes expect (names only; no secret is in any file)

`Lead webhook secret`, `AI endpoint key`, `HubSpot service key`, `Google Sheets`, `Slack bot`, `Mailpit SMTP`.

## Folders

- `local/`: `start.sh` and `stop.sh` run n8n (pinned to 3.5.6, the tested version) and Mailpit (a mail catcher) in Docker for trying the pack on one computer.
- `tools/`: how the pack was built and checked. Not needed to use it.
  - `build_pack.py` writes the four JSON files from `tools/code/*.js` (the Code nodes' source).
  - `test_code.mjs` runs the Code nodes' tests under plain Node.
  - `e2e/e2e_check.py` runs the flows end to end in a throwaway n8n with the HubSpot, Sheets, Slack and SMTP nodes stood in; `e2e/live_check.py` publishes the real Lead intake file in a throwaway n8n with no network; `e2e/validate_params.js` checks every node's settings against n8n's own definitions; `e2e/hubspot_retry_check.py` runs the real HubSpot node in Replay against a stand-in server; `clean_import.py` times a fresh n8n importing the four files; `e2e/sheets_retry_check.py` runs the real Google Sheets node in a throwaway n8n against a stand-in Google server that counts requests, and shows each Sheets write in Lead intake gets 3 attempts (and that the old setting alone gives 1).

## What was and was not tested

All four files import into n8n 3.5.6 and into 2.50.10 (the last 2.x release; the guide says which pack each number was measured on) and pass the repository's pack check. On 3.5.6 the 13 scenarios ran and passed against real free test accounts (HubSpot, Google Sheets, Slack, a local mail catcher) with a local Ollama model scoring the leads. The same 10 leads were then scored through the pack by local Ollama and by Workers AI (`gpt-oss-20b`) changing only the model settings, and each run matched the evaluation code 10 of 10 (2026-12-16). The full 144-lead evaluation, 3 runs each, passes every mark with Claude Sonnet 5.5 (run through Claude Code by the evaluation code, not by the pack) and with the Workers AI model; numbers and limits are in `SETUP.md` section 17. Not run: the pack's own Claude route, other hosted models, and an SMTP server other than the local mail catcher. `SETUP.md` section 17 lists the detail.
