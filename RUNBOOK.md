# Runbook: the lead-to-CRM live demo (Tallpine Studio, fictional)

What to do when the daily check emails you, or a visitor reports a fault. The demo is the Cloudflare Worker `tallpine-lead-twin` at https://lead-to-crm.hariharanmohan.com (code in `twin/`). Made-up data only; nothing here is a client's system.

**How you find out.** The GitHub Actions workflow `daily-check` runs once a day (about 09:37 Singapore time). It reads `/api/health` with the check key and has the twin score one fixed sample lead. A failed run emails you; the run's log names each reason in plain words (it never prints the key).

**Who fixes it.** A work session started from the failed run's log. You approve any deploy. Every deploy goes through `npm run check:release` first (a hook refuses it otherwise).

**The first three things, whatever the alert.** Each command is one step.

Read the last runs and their reasons:

```bash
gh run list --repo hari-mg/lead-to-crm --workflow daily-check.yml --limit 5
```

Read what the twin itself reports (no key: no AI call, no Neurons):

```bash
cd /Users/hariharan/Freelance/samples/lead-to-crm && curl -s https://lead-to-crm.hariharanmohan.com/api/health
```

Read the last stored model errors (read-only, with the provider's own wording):

```bash
cd /Users/hariharan/Freelance/samples/lead-to-crm/twin && npx wrangler d1 execute tallpine-lead-twin --remote --command "SELECT at, model, kind, detail FROM model_events ORDER BY id DESC LIMIT 5"
```

## Model retired (reason: "standby model answering", or a stored error of kind `gone`)

**No automatic fallback.** The standby model is set to the same model as the main one (decision, Hari, 2026-12-16: the screening found one Workers AI model that passes, gpt-oss-20b at effort low; a different standby would score worse). So when Cloudflare retires the model, a new lead ends as "Needs review" with the note that the model is no longer available, nothing else breaks, and this check fails. The recorded run plays only when the day's AI budget is used up, not when a model is retired.

1. Open Cloudflare's model page for `@cf/openai/gpt-oss-20b` and its deprecations notice; note the replacement and the date.
2. Screen the replacement with the eval (`eval/run_eval.py`, the Workers AI adapter) against the pass marks in `config/pass-marks.json`. Do not deploy a model that fails them.
3. Change `CHAT_MODEL` and `CHAT_STANDBY_MODEL` in `twin/wrangler.jsonc` (`tests/test_deploy_config.py` pins the old value: update it in the same commit), run `npm run check:release`, then deploy with your yes.

## AI budget used up (reason: "sample lead did not score: quota", stored error `AiError: 4006 ... daily free allocation`)

Not a fault. The 10,000 Neurons a day on the free plan are one pool for every demo on the account (Agam, sample 1 and this one), and it resets at 00:00 UTC (08:00 Singapore). While it is empty, visitors see "Today's AI budget is used up" and the recorded run, and nothing is saved. The check runs an hour after the reset, so a failure then means something drew the pool down in that hour.

1. Do nothing until the next reset unless it recurs on several days.
2. If it recurs: find what draws the pool (eval runs from this laptop, sample 1's burst) and move that work, or lower `DEMO_CAP_NEURONS` (now 1,500, in `twin/wrangler.jsonc`). Never change the plan to paid without your decision.
3. `check_reserve_used` as the reason means the 30-Neuron reserve for the check itself was spent: look for repeated manual checks.

## Visitors say the form will not send, or Turnstile errors

1. Open the page in a browser: the bot check box under the form should show "Success!" by itself. If it shows an error code, note it (Cloudflare lists them under Turnstile client-side errors).
2. Check the widget `tallpine-lead-twin` in the Cloudflare dashboard (Turnstile): its only hostname must be `lead-to-crm.hariharanmohan.com`, mode Managed.
3. If the secret is suspected leaked or lost: rotate it in the dashboard (you copy the new secret yourself), then put it in the Worker from a Terminal tab, pasting when asked (Claude never reads it):

```bash
cd /Users/hariharan/Freelance/samples/lead-to-crm/twin && npx wrangler secret put TURNSTILE_SECRET
```

4. Never set `TURNSTILE_MODE` in `twin/wrangler.jsonc`: the fake mode is for local tests only and `tests/test_deploy_config.py` fails if it is there.

## D1 limit (reason: "write ceiling is reached")

The twin writes about 42 database rows per lead. It stops taking writes at `DAILY_WRITE_CEILING` (5,000, about 100 leads) so it never uses the account's shared 100,000 free writes a day. Visitors then see "The demo has reached its limit for today, so your lead was not processed. It opens again at 00:00 UTC." (or the recorded run, when the AI budget is also gone).

1. Read `writes_today` and `write_ceiling` in the health report; a one-off busy day clears itself at 00:00 UTC.
2. If it recurs, look for a script or bot sending leads (the 10-a-day limit per visitor is keyed on a hash of IP address plus browser, so many addresses get around it); the Turnstile check is the first defence.
3. Do not raise the ceiling without checking what else on the account uses D1 writes that day (Agam, sample 1).

## Cloudflare account change (sign-in fails, route or database missing, "account" errors on deploy)

The account id, the D1 database id and the custom-domain route are pinned in `twin/wrangler.jsonc`. If the account changes (new account, domain moved, database recreated), the old ids are wrong and `tests/test_deploy_config.py` will not notice by itself.

1. `npx wrangler whoami` shows the signed-in account; compare with the pinned `account_id`.
2. A recreated database needs the three migrations in `twin/migrations/` applied to the new one (`npx wrangler d1 migrations apply tallpine-lead-twin --remote`) and its id pinned. Its seeded sample leads come from `0002_seed.sql`.
3. The subdomain `lead-to-crm.hariharanmohan.com` needs the zone `hariharanmohan.com` on the same account (the deploy creates the DNS record).

## Check key (reason: "no check result: the check key was not accepted")

The key lives only in two places: the Worker secret `CHECK_KEY` and the repo secret `CHECK_KEY`. They must be equal. To make them equal again, generate a new one and put it in both, without printing it:

```bash
cd /Users/hariharan/Freelance/samples/lead-to-crm/twin && K=$(openssl rand -hex 32) && printf %s "$K" | npx wrangler secret put CHECK_KEY && printf %s "$K" | gh secret set CHECK_KEY --repo hari-mg/lead-to-crm; unset K
```

Then run the check by hand:

```bash
gh workflow run daily-check.yml --repo hari-mg/lead-to-crm
```

## A bad deploy (the page broke after a release)

Roll the Worker back to the previous version (list them first with `npx wrangler versions list`):

```bash
cd /Users/hariharan/Freelance/samples/lead-to-crm/twin && npx wrangler rollback
```

Then fix forward in a new commit and release again through `npm run check:release`.

## Proving the failure email works

Run the check once on purpose; it fails without calling the demo, and counts as proven only when you confirm the email arrived:

```bash
gh workflow run daily-check.yml --repo hari-mg/lead-to-crm -f fail_on_purpose=true
```
