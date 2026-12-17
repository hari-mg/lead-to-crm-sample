# Screenshot requests for the walkthrough video (control room, in Chrome)

Sample project, made-up data. The state each shot needs **already exists** (seeded 2026-12-13 about 17:10 UTC, which is 14 Dec 01:10 SGT, through the real local n8n, HubSpot, Sheet and Slack test accounts; recipe in `video/seed_state.py`). Take all of them in one pass. Save each as the file name shown, in `video/stills/` (a PNG; any size from 1000 px wide up; the tool fits it into 1280 x 720 with a caption bar below).

## Rules for every screenshot

1. **Blur before you capture**: any token, key, secret, account id, portal id or address that is not a made-up name. If something sensitive is on screen and you cannot hide it, tell me which shot and I will drop or change it.
2. **Page content only**: crop out the browser's address bar, tabs and bookmarks. Light mode, zoom 100% unless said otherwise.
3. In n8n **never open the Webhook node** (its saved headers hold the webhook secret) **or the Settings node** (holds channel ids and, at launch, the AI address with an account id). Never open a credential. Open only the nodes named below.
4. Slack: show the message with its channel name; Hari's own member name may show (it is the made-up owner mention in the workspace). Do not show the workspace's invite link, the token, or the app's OAuth page.
5. Do not change anything in HubSpot, the sheet or Slack while taking them. Do not mark any lead contacted.

## The shots

| File | Where | Exactly what to show |
|---|---|---|
| `04-canvas.png` | n8n http://localhost:5678, workflow **Lead intake**, Executions tab, **execution 43** (17:10 UTC, Aroha Ngata) | The canvas of that execution with every node that ran green and the item counts on the arrows. Zoom to fit the whole flow. Do not open any node. |
| `05-answer.png` | Same execution 43, double-click the node **Read answer**, Output tab, JSON or Table view | Score `hot`, the reason ("The sender is the owner of Ngata Outdoor Tours..."), and fields (company, role, country, budget_usd, timeline, need). Close the node afterwards. |
| `06-hubspot.png` | HubSpot, Contacts, open **Aroha Ngata** with email `aroha@ngataoutdoortours.example.com` (not the older `aroha.93da2a67@...` one) | The record's properties showing **AI lead score: Hot**, **AI lead reason** and **AI suggested owner: Priya**, plus name, company and email. If the three AI fields are in a collapsed group, expand it. |
| `07-sheet.png` | Google Sheet "Tallpine leads (fictional)", tab **Leads**, rows 30 to 32 (Aroha Ngata, Callum Reid, Luc Tremblay) | Columns C (name) to N (need): name, company, message may be cut, score, reason, owner, country, role, budget, timeline, need. Scroll right so column C is the first one visible; zoom the browser so rows 1 and 30 to 32 and those columns are readable. If row 1 (headers) is frozen it will show; good. |
| `07b-sheet-steps.png` | Same tab, same three rows | Columns O (status) to Y (Lead emailed): status, duplicate, Received, Checked, Scored, Spam check, Duplicate check, Saved to CRM, Added to sheet, Team alerted, Lead emailed. Aroha's row shows **Updated existing lead** in the `duplicate` column; Callum's and Luc's show `skipped` under Team alerted. |
| `08-slack.png` | Slack, **#leads**, the Hot alert for **Aroha Ngata** (posted 01:10 SGT on 14 Dec, which is 17:10 UTC on 13 Dec) | The whole message: owner mention, lead and company, budget line, the HubSpot link, "Sample project, made-up data." |
| `10-duplicate.png` | HubSpot, Contacts, search for the full address `aroha@ngataoutdoortours.example.com` (a shorter text also matches the older test contact `aroha.93da2a67@...`) | The search result list showing **one** contact, Aroha Ngata, with the search text visible. |
| `11-spam.png` | Same sheet, Leads tab, row 33 (**Best SEO Deals**) and row 1 | Columns C to O for that row, with `status` = **Spam**, reason "...not a Tallpine project, and the message is spam", and country empty (the owner column shows Maya: the pack sets an owner before the spam check). |
| `12-nudge.png` | Slack, **#leads**, the **Follow-up needed** message for **Aroha Ngata** (posted 01:14 SGT on 14 Dec, 17:14 UTC on 13 Dec) | The whole message: owner mention, lead, reason, the `contacted_at` instruction, "Sample project, made-up data." (Two other nudges from the same minute are for Oliver Hartley and Marek Kowalczyk; any one of the three is fine, Aroha preferred.) |
| `13-failed-leads.png` | Sheet, tab **Failed leads**, rows 1 to 6 | Columns A to I only (failed_at, email, name, company, failed_step, error, execution_id, status, replayed_at); scroll so J and K (the long JSON columns) are out of view. Row 2 is an old `open` row (camila..., "Replay ...: HubSpot still fails: Email address ... is invalid"); rows 3 and 4 are older `Replayed` rows (Jack Mitchell); rows 5 and 6 are the new `Replayed` rows for oliver.hartley and marek (sheet times 2026-12-13T17:12 UTC = 01:12 SGT on 14 Dec). All of rows 2 to 6 should be visible so `open` and `Replayed` show together. |
| `14-failure-alert.png` | Slack, **#lead-alerts**, the "A lead was not fully processed" message(s) for Oliver Hartley / Marek Kowalczyk (01:11 to 01:12 SGT) | One of them in full: the lead, "Stopped at Duplicate check", the error ("Authorization failed - please check your credentials"), the link to the run. Include both if they fit. |

## What I make myself (nothing to take)

`01-title`, `02-flow`, `03-demo` (the twin page; the deployed demo replaces it after the first deploy), `09-email` (Mailpit, localhost), `15-model` (final card after the model screening), `16-import` (card with the clean-import timings), `17-end`.

## After the pass

Tell me when the files are in `video/stills/`. I will look at each one for anything that should not be public (tokens, ids, real names) before it goes into the video; any I reject I will list with the reason. If a lead, a pack or the prompt changes before launch, the affected shots are taken again (I will say which).
