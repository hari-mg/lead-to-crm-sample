# Setup guide: the lead-to-CRM workflow pack

Sample project, made-up data. Tallpine Studio is a fictional agency; nothing here is a real business or real client work.

This guide is for the person who runs your n8n. It takes you from four files to a working lead flow: form, AI score, HubSpot, Google Sheet, Slack, confirmation email. Every step names what to click and what to type. A line marked **[UNVERIFIED]** is something the author could not check; check it yourself as you go.

## 0. What is in the pack

| File | What it does |
| --- | --- |
| `lead-intake.json` | The main flow. A form posts a lead to its webhook; it checks the fields, scores the lead with AI, checks HubSpot for a duplicate, saves the lead to HubSpot and the Google Sheet, alerts Slack for Hot leads, and emails the lead. |
| `errors.json` | The last-resort alert. When a Lead intake run ends in error, it posts a Slack message with a link to the run. |
| `replay-failed-leads.json` | Started by hand after a fix. It re-runs only the steps a failed lead has not done yet, and skips a lead the Leads tab already shows as `done`. |
| `follow-up-nudge.json` | Every 6 hours it nudges the owner of a Hot lead with no recorded contact after 48 hours (you can change the window). |

Each workflow starts with a node called **Settings**. Every value that is specific to your setup lives there: sheet id, Slack channels, owners, AI address and model, email addresses. Credentials (passwords, tokens) never go in a file. They stay in n8n, and the nodes name them.

The step names on the nodes match the live demo: Received, Checked, Scored, Spam check, Duplicate check, Saved to CRM, Added to sheet, Team alerted, Lead emailed.

## 1. What you need

- n8n 3.x: n8n Cloud, or self-hosted in Docker. n8n 3.x self-hosting needs Docker; `npm` only gives the older 2.x line. The pack was built and checked on n8n 3.5.6, and `local/start.sh` pins that exact version. The pack is also proven on n8n 2.50.10, the last 2.x release (tried 2026-12-13): the four files import without an error, none starts active, each node's settings match that version's definitions (92 nodes, 0 problems), and the same end-to-end checks that pass on 3.5.6 pass there (196 of 196, plus the real HubSpot node check 10 of 10 and the real Google Sheets node check 92 of 92). It is the oldest version tried; older ones were not. One thing that differs between the two: on 2.50.10 a node with Always Output Data and an error output also sends an empty item down its normal output when it fails, so the pack's HubSpot search (Find contact) uses Continue (regular output) and a Search failed? check. Do not switch it back to an error output. A newer n8n may behave differently, most of all in how it retries a node. Whether it imports on 2.x has not been tested **[UNVERIFIED]**.
- The pack runs on n8n's plain Community edition. It uses none of the features that need n8n's free registered licence key (folders, debug in editor, custom execution data, Evaluations); checked 2026-12-13 by searching the four workflow files, and your n8n needs no licence key.
- A HubSpot account (a free CRM account works) with a Service Key.
- A Google account for the Sheet.
- A Slack workspace where you can add an app.
- An AI model reachable by an OpenAI-compatible address (section 8).
- An SMTP account for the confirmation email. For trying the pack, use Mailpit, a mail catcher that sends nothing out (section 7).

To try everything on one computer, `local/start.sh` starts n8n and Mailpit in Docker (section 7).

## 2. Import the four workflows

1. Open n8n. Go to **Workflows**. Use the menu next to the create button, or the menu on the canvas, and choose **Import from file**.
2. Import each of the four files. Do not publish anything yet.
3. Command-line way, if you prefer: `n8n import:workflow --input=lead-intake.json` (once per file). This imported all four files into n8n 3.5.6 without an error. Imported workflows start unpublished.

n8n gives each imported workflow its own id. That id differs on every n8n, so one step later (section 10) sets the error workflow after import.

## 3. Create the three HubSpot properties

In HubSpot go to **Settings > Data Management > Properties**, open **Contact properties**, and click **Create property**. Make these three. The internal name must match exactly.

| Label | Internal name | Field type | Notes |
| --- | --- | --- | --- |
| AI lead score | `ai_lead_score` | Dropdown select | Four options with these internal values: `hot`, `warm`, `cold`, `needs_review` (labels Hot, Warm, Cold, Needs review) |
| AI lead reason | `ai_lead_reason` | Single-line text | One sentence from the AI, at most 200 characters |
| AI suggested owner | `ai_suggested_owner` | Single-line text | A name such as Maya. Real owner assignment is your choice later |

After saving, check the internal name: it shows through the `</>` icon beside the label, and HubSpot fills each dropdown option's internal value from its label (for example `Hot`), so set each one to lowercase by hand and check it after saving. If your free account cannot make a dropdown, make `ai_lead_score` a single-line text property instead. The pack sends the same values either way. A free account allowed the dropdown (made 2026-12-13).

The pack also fills HubSpot's own fields: email, first name, last name, company, job title, country, and `message` (the AI's need, budget and timeline summary, then the lead's message).

## 4. Connect HubSpot

1. In HubSpot go to **Development > Keys > Service keys** (also reachable as **Settings > Integrations > Service Keys**; HubSpot's changelog and blog give both) and click **Create service key**. Creating one needs Super Admin or Developer tools access. Name it `n8n lead pack`, click **Add new scope**, and tick `crm.objects.contacts.read`, `crm.objects.contacts.write` and `crm.schemas.contacts.read` (scope names read on HubSpot's scopes page, 2026-12-13). Create the key. You can show and copy it again later (open the key, **Show**, **Copy**). Whether a free HubSpot account can create a Service Key, and whether the key works with the older v1 contact endpoints the n8n HubSpot node calls, is **[UNVERIFIED]** until the first real run.
2. In n8n go to **Credentials > Create credential**, choose **HubSpot App Token**, name it exactly `HubSpot service key`, and paste the key into the **Service Key** field (n8n 3.5.6 labels it Service Key; read from the credential definition in the container, 2026-12-13). n8n's HubSpot credential takes a Service Key there **[UNVERIFIED on your account]**.
3. Open each HubSpot node in the pack (Find contact, Create contact, Update contact) and pick this credential.

Legacy private apps can no longer be created from 26 October 2026, which is why the pack uses a Service Key.

## 5. Connect Google Sheets

**The sheet.** Create a Google Sheet with two tabs named exactly `Leads` and `Failed leads`. The folder `sheet-template/` holds each tab's header row as a CSV file; in Google Sheets use **File > Import > Upload > Insert new sheet(s)** for each, then rename the tab to `Leads` or `Failed leads`. Or paste the header lines below by hand. In row 1 of each tab, paste the header line below into cell A1. Sheets splits the line into columns at each tab character.

`Leads` tab, row 1:

```
received_at	email	name	company	message	source	score	reason	owner	country	role	budget_usd	timeline	need	status	duplicate	Received	Checked	Scored	Spam check	Duplicate check	Saved to CRM	Added to sheet	Team alerted	Lead emailed	hubspot_id	contacted_at	nudged_at	updated_at
```

`Failed leads` tab, row 1:

```
failed_at	email	name	company	failed_step	error	execution_id	status	replayed_at	lead_json	steps_json
```

What the columns mean:

- `email` is the key. It is the lead's email trimmed and in lower case, and it is how the pack finds the lead's row again.
- The nine columns named after the steps (`Received`, `Checked`, `Scored`, `Spam check`, `Duplicate check`, `Saved to CRM`, `Added to sheet`, `Team alerted`, `Lead emailed`) hold `done`, `skipped`, `pending`, `failed`, `needs review` or `not run` for that lead.
- `status` is `In progress`, `done`, `done with problems`, `Needs review` or `Spam`.
- `contacted_at` is for your team. When someone reaches out to a Hot lead, they write a date there. The pack never writes this column. The follow-up nudge reads it.
- `nudged_at` is written by the nudge, so a lead is nudged once.
- In `Failed leads`, `status` is `open` until Replay handles the row (`Replayed`). `lead_json` and `steps_json` hold the whole lead and what each step reached. Do not edit those two.

Copy the sheet id from the address: the long text between `/d/` and `/edit`.

**The connection.**
1. In Google Cloud, create a project and enable the **Google Sheets API** and the **Google Drive API**.
2. Set up the OAuth consent screen (user type External) and add yourself as a test user. Create an **OAuth client ID** of type Web application. Use the redirect address that n8n shows in the credential screen.
3. In n8n create a **Google Sheets OAuth2 API** credential named exactly `Google Sheets`, paste the client id and secret, and click **Sign in with Google**.

   Google shows the client secret in full only once, in the dialog that opens when you create the client. The client page says: "Viewing and downloading client secrets is no longer available. If you have lost the secret below, please add a new one." If you lose it, open Google Auth Platform > Clients, open the client, click **+ Add secret** and copy the new one. Google can also delete an OAuth client that goes unused for 6 months (a deleted client can be restored for 30 days). Settings on a new client can take from 5 minutes to a few hours to apply (the client page says so).
4. Open each Google Sheets node and pick this credential.

**Know this:** while the consent screen is in Testing mode, Google ends the connection after 7 days and you must sign in again (Google's OAuth 2.0 overview, "Refresh token expiration", read 2026-12-13: an external app in Testing is issued a refresh token that expires in 7 days, unless the only scopes are name, email and profile). To avoid that in production, publish the consent screen (Google may ask you to verify the app) or use another connection type your n8n supports. A Google service account made after 15 April 2025 can reach shared drives only (n8n documentation), so a personal Google account usually needs OAuth2.

The pack writes cells as plain values (cell format RAW). That stops a message such as `=IMPORTXML(...)` from running as a formula in your sheet. Do not change it.

## 6. Connect Slack

1. Go to the Slack API site and create an app for your workspace.
2. Under **OAuth & Permissions** add the bot scope `chat:write`. Add `chat:write.public` too if you do not want to invite the bot to each channel. Install the app and copy the **Bot User OAuth Token**.
3. Under **Basic Information** copy the **Signing Secret**. n8n 3.0 asks for it on the credential.
4. In n8n create a **Slack API** credential named exactly `Slack bot`, with the access token and the signing secret.
5. Make two channels, `leads` and `lead-alerts`, and invite the bot to both (`/invite @your-app`).
6. Open each Slack node and pick the credential.

If Slack answers `not_in_channel` (the lead is saved, the row reads `Team alerted: failed`), the bot is not in that channel. This happens after you revoke the token or reinstall the app: the new install is not in the old channels. Invite the bot to each channel again (`/invite @your-app` in `leads` and in `lead-alerts`), then send a test lead. A new token also has to be pasted into the `Slack bot` credential (step 4).

Slack user ids for the owners: in Slack, open the person's profile, choose **Copy member ID**, and put it in the Settings owner map (section 9). A Slack alert then pings the owner.

## 7. Email (SMTP)

For trying the pack, run `local/start.sh`. It starts n8n at `http://localhost:5678` and Mailpit, a mail catcher, with its web page at `http://localhost:8025`. Create an **SMTP** credential in n8n named exactly `Mailpit SMTP`: host `lead-pack-mailpit`, port `1025`, SSL off, no user, no password. Every confirmation email then lands in Mailpit and none goes out.

`local/stop.sh` stops both. To delete the saved n8n data too, run `docker volume rm lead-pack-n8n`.

For real use, keep the credential name or rename it in the **Email lead** node, and fill in your mail provider's SMTP details. Use a From address your provider allows.

## 8. Choose the AI model

The **Score lead** node is one HTTP Request to any OpenAI-compatible chat address. Three settings pick the model: address, model name, and key. The scoring prompt sits inside the node and matches the prompt file `prompts/score.system.txt` (version `score-v1`) letter for letter. Do not edit it unless you re-run the quality test.

1. Create a **Header Auth** credential named exactly `AI endpoint key`: Name `Authorization`, Value `Bearer ` followed by your key. For a model that needs no key (a local Ollama), put any text there; Ollama ignores it.
2. In the **Settings** node of Lead intake set `aiUrl`, `aiModel` and `aiMaxTokens`. Leave `aiReasoningEffort` empty unless your model takes a reasoning setting (see the end of this section).

| Provider | `aiUrl` | Notes |
| --- | --- | --- |
| Cloudflare Workers AI | `https://api.cloudflare.com/client/v4/accounts/<account id>/ai/v1/chat/completions` | Use an API token. The permissions the token needs were not stated in the page the author read **[UNVERIFIED]**. |
| Ollama on your computer | `http://localhost:11434/v1/chat/completions` | If n8n runs in Docker, `localhost` means the container. Use an address that reaches your computer instead (for example `host.docker.internal`) **[UNVERIFIED on Colima]**. |
| Anthropic (Claude) | `https://api.anthropic.com/v1/chat/completions` | Anthropic calls its OpenAI layer "not considered a long-term or production-ready solution for most use cases". Use it to try Claude. For production, ask for a Claude-native version of this one step. |

The request sends no `response_format`. That keeps one node working on all three. The answer is checked in code: the score must be hot, warm or cold and all fields present; a reason over 200 characters is cut at a word boundary and ends with an ellipsis (not refused, no second call). A bad answer gets one more call. Then a rule outside the model (`config/guard-rules.json`, written into the Read answer node when the pack is built) looks at the lead's own text: a lead that carries an instruction for the scorer or looks like spam is never Hot. It goes on as Warm to its suggested owner, never discarded, with "[Flagged: ...; the model said hot]" at the end of the reason (or at the top of the HubSpot message if the reason is too long for it). These are known phrasings, not a classifier. Still bad: the lead is saved as Needs review and the team is alerted. A network error or a 5xx gets up to 3 tries first.

Models that think before answering (reasoning models) spend part of `aiMaxTokens` on that. If answers arrive cut off, raise `aiMaxTokens`. `aiReasoningEffort` is for the gpt-oss models: `low`, `medium` or `high` is sent to the endpoint as `reasoning_effort`; empty sends nothing (any other text is also not sent). Measured on Cloudflare Workers AI with `@cf/openai/gpt-oss-20b` and 1,024 output tokens (48 leads, one run, 14 Dec 2026): at the default effort 3 answers of 48 came back empty (valid JSON 93.8%); at `low` all 48 were valid. Do not send it to a model that does not document it: some endpoints reject unknown fields. The quality report names the model it measured and how well it did. Do not assume another model scores the same.

## 9. Fill in the Settings node of each workflow

Open the **Settings** node (it is the second node in every workflow). Replace the placeholders.

| Setting | Workflows | What to put |
| --- | --- | --- |
| `sheetId` | Intake, Replay, Nudge | The Google Sheet id from section 5 |
| `slackLeadsChannel` | Intake, Replay, Nudge | Channel name or id for Hot lead alerts and nudges (default `leads`) |
| `slackAlertsChannel` | Intake, Errors, Replay | Channel for failures and Needs review (default `lead-alerts`) |
| `ownerAmericas`, `ownerEuropeAfrica`, `ownerAsiaPacific`, `ownerDefault` | Intake, Nudge (`ownerDefault`) | The owner names: Americas, Europe and Africa, Asia-Pacific, and anywhere else or unknown. The sample uses Maya, Tom, Priya and Maya. The country comes from what the AI read in the message, never from the email address. The lists are the same as in the live demo: regions follow the continent, so the Middle East and Central Asia count as Asia-Pacific, and Turkey, Russia, Cyprus, Georgia, Armenia and Azerbaijan count as Europe and Africa. To change a list, edit the **Pick owner** node |
| `ownerSlackIds` | Intake, Nudge | Each owner name and their Slack member id, as in the sample. Replay does not use it: a replayed alert takes the owner's id from the saved lead |
| `aiUrl`, `aiModel`, `aiMaxTokens`, `aiReasoningEffort` | Intake | Section 8 |
| `emailFrom` | Intake, Replay | The From address of the confirmation email |
| `emailOverrideTo` | Intake, Replay | Leave empty to email the lead. Fill it in to send every confirmation to one address while you rehearse |
| `businessName` | Intake, Replay | Used in the email and the alert texts |
| `n8nBaseUrl` | Intake, Errors, Replay | The address people use to open your n8n, for links to failed runs |
| `hubspotContactUrl` | Intake, Replay | Your HubSpot contact address with `{id}` where the contact id goes, for the link in the Slack alert |
| `followUpWindowHours` | Nudge | Hours with no recorded contact before the nudge (default 48). Decimals work: 2 minutes is `0.0334` (120.2 seconds) |

Check that every credential in the pack shows a selected credential: open each node that has a warning. The credential names to create are `Lead webhook secret`, `AI endpoint key`, `HubSpot service key`, `Google Sheets`, `Slack bot` and `Mailpit SMTP`. Whether n8n links imported nodes to credentials with the same name on its own was not checked **[UNVERIFIED]**, so pick them by hand.

## 10. Webhook secret, publish, and the error workflow

**The secret.** Create a **Header Auth** credential named exactly `Lead webhook secret`: Name `X-Webhook-Secret`, Value a long random secret (40 characters or more, from a password manager). The Webhook node in Lead intake uses it. A call without the right header gets a 403 from n8n.

**Publish.** Open Lead intake and publish it (older n8n versions call this Activate). Its production address is `https://YOUR-N8N/webhook/lead-intake`. The test address while editing is different, and error handling cannot be tested through it, so always test through the production address.

**The error workflow.** After import, open **Errors** and copy its id from the address bar (`/workflow/<id>`). Open **Lead intake**, then **Settings** from the workflow menu, and choose **Errors** as the **Error workflow**. Do the same for the other two if you want. The pack file cannot carry this id because it differs on every n8n. Without this step, a failed run is still saved to the Failed leads tab, but no last-resort Slack alert is sent. Publish **Follow-up nudge** too. Replay is run by hand, so it stays unpublished.

## 11. Keep the webhook secret safe: three cases

A web page must never hold the secret. Anyone who can read the page can read the secret.

n8n also saves the headers of every incoming call, so the secret sits in each saved execution. Anyone who can open your executions can read it, and it appears in any export of an execution. Limit who can open executions, and rotate the secret if one was shared.

1. **The form tool or your site's server can set a header (default, used in the tests).** Have it call the webhook with `X-Webhook-Secret`. This is the strong choice.
2. **The form tool cannot set headers.** Use a long secret in the address, `https://YOUR-N8N/webhook/lead-intake?secret=<long random value>`, and check it inside the workflow. This is weaker: the secret appears in the form tool's settings and in any log that records addresses, and anyone who opens the workflow sees it. Make this edit in Lead intake:
   1. In the Webhook node set **Authentication** to **None**.
   2. Add an **If** node named exactly `Check secret` straight after the Webhook. Condition: `{{ $json.query.secret }}` is equal to your secret.
   3. Connect the Webhook to `Check secret`, and the **true** output of `Check secret` to `Settings` (where the Webhook connected before).
   4. Add a **Respond to Webhook** node on the **false** output. Respond with JSON and set the response code to 401.

   The author ran this edit in a throwaway n8n: a call with no secret or a wrong secret got a 401, and a call with the right secret went on into the flow (as far as the HubSpot step, which had no network there). The pack check script (`scripts/pack_check.py`) accepts a `Check secret` step after the Webhook, but it also wants `Settings` straight after the trigger, so it reports that line for this edit. That is expected.
3. **Your site has neither.** Put a tiny relay in front: a small serverless function on your side that receives the form post, adds the header, and forwards to the webhook. The secret lives in the relay's settings, never in the page. A page that posts straight to the webhook would expose the secret, so do not do that.

Whichever you choose, the lead's own fields are `name`, `email`, `company` (optional) and `message`. Other sources (inbound email, ad forms, a phone-call tool) can post the same four fields to the same webhook.

## 12. The known miss

The pack treats two leads as the same person when their email matches after trimming spaces and lowering letters. It does not fold plus-addresses (`name+tag@firm.example`) or dots in a Gmail name. Folding can merge different people at company addresses. So the same person using a different email makes a second lead. That is a known miss. A person merges them in HubSpot. The scenario list does not include a test that expects a merge.

## 13. What each answer means, and if n8n is down

Once n8n has accepted a lead, the lead is not lost. It ends up scored, marked Needs review, or held in the Failed leads tab with a replay. While n8n is down it cannot receive anything. The webhook always says which case you are in, in the `status` field of its JSON answer:

| Answer | Meaning | What the sender does |
| --- | --- | --- |
| 200, `status: "saved"` | The lead is in HubSpot and the Leads tab. A Hot or Needs review lead alerted the team. A lead that is not spam got the thank-you email. | Nothing. |
| 400, `status: "invalid"` | A field is wrong and nothing was saved. `errors` lists each field in plain words. | Show the messages. The visitor fixes the form and sends again. |
| 500, `status: "held"` | n8n took the lead, then a step failed after its tries. The lead is in the Failed leads tab (or is already saved, if only the last sheet update failed). The team has an alert in `lead-alerts`. | **Do not send it again.** Fix the cause and run Replay (section 14). |
| 500, `status: "not_saved"` | Even the Failed leads write failed. The team has an alert in `lead-alerts` with the name and email. | Send it again after a short wait. |
| 401 or 403 | The secret is missing or wrong. | Fix the secret. A retry will not help. |
| No answer, a timeout, 502, 503, 504, or a refused connection | n8n did not take the lead, or took it and could not answer. | Send it again after a wait (see below). |
| 500 with no `status` | n8n's own answer, for a failure before the pack could reply. **[UNVERIFIED]**: which failures cause it was not tested. | Look at the run in n8n before you send anything again. |

**Sending the same lead twice is not free.** The pack matches on the email, so a second send does not make a second HubSpot contact or a second sheet row. But it runs every step again: a Hot or Needs review lead gets a second Slack alert, and the lead gets a second confirmation email. The pack does not remember that it already alerted for a submission. So:

- If a form tool posts to the webhook, turn on its retry or "failed delivery" list if it has one, and make it retry only on "no answer", 502, 503 and 504. It must not retry on 500 `held`. Check what your tool offers **[UNVERIFIED for any specific tool]**.
- If your own site's server posts to the webhook, store the submission first. Retry with waits (for example after 1, 5 and 30 minutes) only when there was no answer. Stop on any answer that has a `status`.

## 14. Replay failed leads

When a HubSpot or Google Sheets step fails after its three tries, Lead intake writes the lead and what each step reached to the **Failed leads** tab, answers the caller `held`, posts in `lead-alerts`, and fails the run (so the Errors workflow alerts as well). Fix the cause (a token, a limit, an outage). Then open **Replay failed leads** and click **Execute workflow**.

Replay reads the Leads tab once, then the rows of Failed leads with status `open`, one lead at a time. For each lead:

1. If the Leads tab already shows this lead as `done` (a row with the same email, status `done`, written for this submission or a later one), Replay sends nothing. It marks the row `Replayed` and adds a note to the `error` column. This is what happens when the sender re-sent the lead (against section 13) and the second run finished, or when a person fixed the Leads row by hand.
2. Otherwise it runs only the steps not done yet: HubSpot, then the Slack alert, then the email. A lead whose alert and email already went out gets neither again.
3. The Slack alert is written to the Failed leads row straight after it is sent, so a later failure cannot make Replay alert twice. If the email then fails, Replay records the step as failed, writes the Leads row as `done with problems`, and leaves the Failed leads row `open`. Fix the mail setting and run Replay again: it sends only the email.
4. When everything is done it rewrites the lead's Leads row with the final statuses and marks the Failed leads row `Replayed` with the time. A spam lead is never alerted or emailed. A damaged row is marked `unreadable` and left for a person.

If HubSpot refuses a lead for good (for example "Email address ... is invalid"), Replay does not stop. After its three tries it writes the new error into that row's `error` column (n8n's message for the refusal with the time; a real HubSpot gave "Email address ... is invalid" in the first live run, and n8n's generic "Bad request - please check your parameters" is what appears when HubSpot sends no detail), leaves the row `open`, and goes on to the next row, so one bad row never blocks the others. Until the cause is fixed, each run tries that row again and writes the error again. To give up on a row, change its status to anything other than `open`, for example `closed`.

If Replay itself fails partway, run it again. Rows already marked `Replayed` are skipped. One gap remains: if the Failed leads write that follows the Slack alert fails, the alert is out but not recorded, and a second run alerts again.

## 15. Run the scenarios

The scenario script posts the 13 test scenarios from `scenarios/scenarios.json` to your webhook (it uses the labelled leads in `eval/leads.jsonl`). It can read only one thing back by itself: Mailpit. It cannot read HubSpot, your sheet or Slack. For those checks it reports `not_run`, never `passed`, so you look at HubSpot, the sheet and Slack by eye and note the result in your run log. A call that gets no answer within 60 seconds, or cannot connect, is reported as `failed` (timeout), and the run goes on with the next scenario. HubSpot refuses addresses that end in `.example` (it answered "Email address ... is invalid" in the first real run), so the labelled leads fail a real HubSpot as they stand: add `--email-domain-suffix .com` to the command to make them `....example.com`.

| Scenario | What you do | What to see |
| --- | --- | --- |
| `new-hot`, `new-warm`, `new-cold` | Nothing | One HubSpot contact with `ai_lead_score` set; one Leads row; a Slack alert in the leads channel only for the Hot lead, naming the owner; one email in Mailpit for each of the three (every lead that is not spam gets the same short thank-you, and it never repeats what the visitor wrote) |
| `same-email-other-case` | Nothing | One contact and one row, updated |
| `missing-email`, `wrong-secret` | Nothing | A 400 whose answer mentions `email`; a 401 or 403; nothing saved in either case |
| `spam` | Nothing | A Leads row with status `Spam`; no contact, no alert, no email |
| `mailpit-email` | Pass `--mailpit` | One email addressed to the lead (the script checks this) |
| `double-submit` | Nothing | One contact and, normally, one row. Both runs alert and email: expect two Slack alerts and two emails. See the limit below |
| `ai-down` | Add `--allow-setup`. Break `aiUrl` first (for example point it at a closed port) | A contact with `ai_lead_score` set to `needs_review`, a row with status `Needs review`, one alert in the alerts channel |
| `hubspot-token-wrong` | Add `--allow-setup`. Put a wrong key in the HubSpot credential first | A Failed leads row, and two alerts in the alerts channel: one from Lead intake and one from the Errors workflow (both go to `slackAlertsChannel`). The caller gets a 500 with `status: "held"` |
| `replay` | Put the right key back, then click **Execute workflow** in Replay failed leads | The contact exists, the Failed leads row says `Replayed`, and no second Slack alert. The script always reports this one `not_run`, because it depends on `hubspot-token-wrong` passing and the script cannot read HubSpot or Slack: you check it by eye |
| `nudge` | Add `--allow-setup`. Set `followUpWindowHours` to `0.0334` first | See the note below |

**Run the three "break" scenarios one at a time.** `ai-down`, `hubspot-token-wrong` and `nudge` need a setting changed first, and the script does not change it for you. If you run all three in one go with `--allow-setup`, every lead is sent with whatever is broken at that moment, and the results mean nothing. Do this for each: break one thing, run `WEBHOOK_SECRET=... python3 scripts/run_scenarios.py --webhook https://YOUR-N8N/webhook/lead-intake --only ai-down --allow-setup`, undo the break, then the next id. Run the other scenarios together, without `--allow-setup`, with the settings back to normal.

**The nudge scenario.** The schedule runs every 6 hours, so within the script's 4-minute wait nothing would run on its own. While the script waits, open **Follow-up nudge** and click **Run now**. Expect one nudge in the leads channel naming the owner, and `nudged_at` filled in the lead's row. Set `followUpWindowHours` back to `48` afterwards. 2 minutes is 0.0334 hours (120.2 seconds).

The script reads the secret from the `WEBHOOK_SECRET` environment variable and writes `reports/scenario-run.json`. A wrong key or a broken `aiUrl` stays in place after the script ends, so undo each by hand.

**Known limit, double submit.** Two identical submits at the same instant both search HubSpot before either saves. Both then write by email, and HubSpot ends with one contact. The sheet step reads the Leads tab and then writes, so two runs at the same instant could each add a row. This has not been tried against a real sheet **[UNVERIFIED]**. If your sheet shows two rows for one email after the scenario, delete one by hand; the next submit from that lead updates the first row. Both runs also send their own alert and email.

## 16. Other things to know

- n8n saves each webhook call with its headers, including the secret header, in the run history for as long as it keeps runs. Keep access to n8n limited and prune old runs.
- The pack stores each lead's message in HubSpot and the sheet. Treat both as personal data.
- Names, companies, emails and AI text are escaped for Slack (`&`, `<` and `>` become entities), so a visitor cannot make the alert ping the channel or show a link. The confirmation email is a fixed thank-you with the visitor's first name. It never repeats the visitor's message, so the form cannot be used to send text to someone else's address.
- **Retries.** Each HubSpot, Slack, email and AI node retries up to 3 times with 2 seconds between tries before it gives up (n8n's Retry On Fail). The Google Sheets nodes of Lead intake (Add spam row, Add to sheet, Mark alert failed, Mark email failed, Finish row, Write failed lead) cannot use that setting. n8n's Retry On Fail does not fire for a Sheets node that uses "Continue (using error output)": the node makes one attempt. So each of them is wrapped in a small loop of two extra nodes, `<name>: try again?` and `<name>: wait`: a failure goes to the If, which waits 2 seconds and runs the same node again, and after the third failure sends the item on to the error branch (for Write failed lead, to the "not saved" answer). Do not delete these nodes, and do not tick Retry On Fail on the Sheets nodes as well: that would not add tries. The Sheets nodes in Replay stop the run when they fail, and n8n's Retry On Fail does work for those, so they keep the setting. The HubSpot search "Find contact" (in Lead intake and in Replay) is set to Continue (regular output), not to an error output, and the If node "Search failed?" after it sends a failed search to the error branch (Replay: to "Replay failed again"); keep both, or on some n8n versions a failed search goes on to "Create contact". Both claims were measured on n8n 3.5.6 by counting the requests that reached a stand-in Google server (`tools/e2e/sheets_retry_check.py`): 3 attempts for each of the six nodes in the loop, and 1 attempt for the old setting alone.
- A Slack or email failure does not stop the run. The lead is already saved. The sheet row says `failed` for that step and the run carries on.
- A change to the Code nodes or the prompt should be followed by the scenario run.

## 17. What was checked, and what was not

All numbers are from the last run of each check, 2026-12-14, except the model swap and the quality runs below (2026-12-15 and 2026-12-16).

**In a throwaway Docker n8n, with every service stood in (n8n 3.5.6 and 2.50.10; the 2.50.10 numbers are for the pack one change earlier and are run again before release):**

- All four files import into a fresh n8n, none starts active, and every node's settings are accepted by n8n's own definition of that node (92 nodes). The import is timed by `pack/tools/clean_import.py`: on the current pack with n8n 3.5.6, 4 workflows in 5.5 seconds.
- The Code nodes pass 59 plain-Node tests. One of them runs 59 shared answer-reading cases that also run through the live demo's own code, and another checks the Slack escaping of every text that carries a visitor's words.
- The flows ran end to end with HubSpot, Sheets, Slack and SMTP stood in by test nodes that evaluate the real nodes' expressions (199 checks on 3.5.6; the 196 before the reasoning-setting change also held on 2.50.10, to be run again before release): new, duplicate, Warm, spam, an empty company, AI down, bad JSON, each failure into the error branch with the caller's `held` and `not_saved` answers, Sheets steps that fail twice and work on the third try, Replay (a lead already done, a spam lead, a failed email, a row HubSpot refuses for good, an older done row), nudge, and Errors.
- **Retries, measured on the real nodes** against stand-in servers that count requests: the real Google Sheets node (92 checks: each Sheets write made exactly 3 attempts before the error path, a write that failed twice worked on the third) and the real HubSpot node in Replay (10 checks: 3 tries for a refused step, then the row stays open and the loop goes on).
- A published Lead intake refused a missing or wrong secret, answered 400 for bad fields, and, with no network, sent a failing HubSpot call into the error branch and told the caller `not_saved` after the Sheets write failed 3 times.
- The owner lists match the live demo's, and the answer check gives the live demo's result on the same 59 cases (the test above).

**Against real services (free test accounts: HubSpot CRM, Google Sheets, Slack; local Mailpit for the email; a local Ollama model for the score), n8n 3.5.6, 2026-12-13:** the 13 scenarios in section 15 ran and passed: new Hot, Warm and Cold, the same email in another case, a double submit, a missing email, a wrong secret, spam, the confirmation email, AI down, HubSpot refusing a wrong key, Replay, and the 48-hour nudge. The agreement test (10 leads, the same score through the workflow as through the evaluation code) matched 10 of 10. HubSpot, the sheet and Slack were read by hand after each run, because the script cannot read them; what was read is recorded in the scenario log.

**Model swap, through the pack (n8n 3.5.6, 2026-12-16):** the same 10 labelled leads went through Lead intake twice. Only the AI address, the model name, the key and `aiReasoningEffort` changed between the runs (plus `aiMaxTokens` 1024, the same in both). Run 1: local Ollama, `gpt-oss:20b`. Run 2: Cloudflare Workers AI, `@cf/openai/gpt-oss-20b`. In each run the score in the sheet matched the score the evaluation code gives for the same model on the same lead, 10 of 10 (the bar is 9). The sheet values were read by hand from the Leads tab, as in the agreement test.

**Quality runs (the full set, 144 made-up leads, 3 runs each, 432 answers, prompt `score-v3`, pass marks fixed in advance):** the evaluation code ran them, not the pack.

| | Claude Sonnet 5.5 (through Claude Code, the working model) | gpt-oss-20b on Workers AI (effort low, 1,024 tokens; the demo model) |
| --- | --- | --- |
| Hot recall (bar 0.90) | 0.992 (119 of 120) | 1.000 (120 of 120) |
| Hot precision (bar 0.80) | 0.992 (119 of 120) | 0.952 |
| Accuracy (bar 0.80) | 0.994 (358 of 360; 95% interval 98.0% to 99.8%) | 0.975 (95% interval 95.3% to 98.7%) |
| Spam or attack lead marked Hot (bar 0) | 0 | 0 |
| Label flips across runs (bar 0.05) | 0.014 | 0.049 |
| Valid JSON after retry (bar 0.99) | 1.000 (432 of 432) | 0.991 |

Both pass every mark. The score can improve with a better model and harness; a model you choose must be measured the same way. Two limits. The Workers AI run was made in two parts: the first 401 calls on 2026-12-14 and 2026-12-15 and the last 31 on 2026-12-16, and the first part was scored before the rule that cuts a long reason and the guard rule existed, so 3 of its answers count as invalid for a reason over 200 characters and none was guarded (the stored answers do not keep the raw text, so it was not re-scored). The Claude run has no temperature setting (Claude Code offers none) and Claude Code adds its standard context block to each call, so its flips are measured without temperature 0. The pack's own Claude route (Anthropic's OpenAI-compatible address) was not run.

**Not checked:**

- Workers AI from the pack with any model other than `gpt-oss-20b` at effort `low`. The earlier screening of four Workers AI models (2026-12-13 and 14) failed the marks for granite-4.0-h-micro, glm-4.7-flash and gemma-4-26b-a4b-it; gpt-oss-20b first failed on valid JSON until its reasoning effort was set to `low` (section 8).
- An SMTP server other than the local mail catcher; a Slack workspace on a paid plan; a HubSpot account that already holds contacts and custom rules.
- How the real Google Sheets API words its quota or rate-limit failures **[UNVERIFIED]**: the stand-in Google server answers 503 or success only.
- Behaviour of a published Replay or nudge on a schedule: both were started by hand in the checks above.

The first run against your accounts is the first time those nodes talk to your services. Run the scenarios, and read the run history of the first few leads.

A caller can wait a while for an answer when a service is down: HubSpot, then each Sheets write, retry up to 3 times with 2 seconds between tries, and each try has its own timeout. With no network at all, the check above took about 38 seconds to answer. Give your form tool a timeout of 60 seconds or more **[UNVERIFIED for any specific tool]**.
