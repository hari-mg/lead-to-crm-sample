# Lead to CRM: a sample project

Sample project, made-up data. Tallpine Studio is a fictional agency. This is a working sample, not client work.

A website lead goes in. An AI step scores it Hot, Warm or Cold with a one-sentence reason. The lead lands in HubSpot with an owner, in a Google Sheet, and in Slack if it is Hot. The sender gets a confirmation email, and a Hot lead nobody has contacted after 48 hours gets a nudge. When a step fails, the lead is kept and can be replayed.

Live demo: https://lead-to-crm.hariharanmohan.com (a capped web version of the same logic; it runs a free model and says so on the page).

## What is in here

| Folder | What it is |
| --- | --- |
| `pack/` | The product: four n8n workflows, a setup guide (`pack/SETUP.md`) and the sheet template. Start with `pack/README.md`. |
| `twin/` | The web demo: a Cloudflare Worker with a D1 database, its tests and its page. It runs the same scoring rules as the pack, with real HubSpot, Sheets and Slack replaced by labelled stand-ins. |
| `eval/` and `prompts/` | The 144 made-up leads with their labels, the scoring prompt, and the runner that scores them. |
| `config/` | Pass marks, the rules that keep an attack or spam lead from being scored Hot, and model prices. |
| `docs/` | The release report (every score and every miss, with the run's settings) and the pictures the case study uses. |
| `video/` | The scripts and cards for the walkthrough video. |
| `scripts/`, `tests/` | Checks that tie the numbers, pages and configuration together. |
| `RUNBOOK.md` | What to do when the daily check of the live demo fails. |
| `DESIGN.md` | The design system of the demo page. |

## Run the tests

Needs Node (the author used v26) and Python 3.

```bash
cd twin && npm ci && npm test
```

```bash
cd twin && npm run typecheck
```

```bash
python3 -m unittest discover -s tests
```

Some Python tests check files that only the author's repository has (the daily-check workflow, the git-ignored run reports); in this copy they are skipped and say so.

## What was and was not checked

Every quality number is in `docs/release/release-report.json`, with the model, the prompt version and the settings it was measured with. The scores in the case study are for Claude Sonnet 5.5; the live demo runs a free Cloudflare model, and its scores are listed beside them. Everything ran on made-up leads. Nothing here ran against real customers. `pack/SETUP.md`, section 17, lists what was checked and what was not.

## How a client version would differ

Each pack workflow has a Settings node for the owners, channels, sheet, email addresses and AI endpoint (`pack/SETUP.md`, section 9). To swap the model, change the endpoint, the model name and the key there; the swap was tested on a local model and on a Cloudflare model (`pack/SETUP.md`, section 17). The demo in `twin/` takes its model from the `CHAT_PROVIDER` and `CHAT_MODEL` settings in `twin/wrangler.jsonc`.

## Licence

All rights reserved. You may read the code and run it on your own machine to see how it works. Apart from what GitHub's own terms let every user do with a public repository (view it and fork it on GitHub), nothing here is licensed for copying, reuse or resale, and the package files say `UNLICENSED`. The Overpass font in `twin/public/fonts/` is under its own licence (SIL Open Font Licence 1.1); see `twin/public/fonts/NOTICE.txt`.
