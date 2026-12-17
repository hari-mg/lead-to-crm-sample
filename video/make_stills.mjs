// Makes the stills Claude owns: title, flow, import and end cards (HTML shot with Playwright) and the Mailpit confirmation email.
// Run from the repo root:  node video/make_stills.mjs
// Numbers on the import card come from reports/procedures/clean-import.json and on the model card from reports/eval-report.json and reports/procedures/swap.json, never typed here. Sample project, made-up data.
import { chromium } from "../twin/node_modules/playwright-core/index.mjs";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
mkdirSync(join(here, "stills"), { recursive: true });
mkdirSync(join(here, "cards"), { recursive: true });

// The look comes from DESIGN.md: the cards link twin/public/tokens.css and video/cards.css (the token test checks both) and are shot as files.
const ICON = { hot: '<svg viewBox="0 0 24 24"><path d="M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 .3 1.2 1 2 2 2 0-3-.5-5 1-8z"/></svg>', warm: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/></svg>', cold: '<svg viewBox="0 0 24 24"><path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9"/></svg>' };
const page = (body, cls = "") => `<!doctype html><html lang="en" data-theme="light"><meta charset=utf-8><link rel="stylesheet" href="../../twin/public/tokens.css"><link rel="stylesheet" href="../cards.css"><body class="${cls}">${body}</body></html>`;

const imp = JSON.parse(readFileSync(join(root, "reports", "procedures", "clean-import.json"), "utf8"));
const rows = imp.versions.filter((v) => v.n8n).map((v) => `<tr><td>n8n ${v.n8n}</td><td>${v.four_imports_s} s</td><td>${v.workflows} workflows, ${v.active} active</td><td>${v.parameter_check}</td></tr>`).join("");
const ev = JSON.parse(readFileSync(join(root, "reports", "eval-report.json"), "utf8"));
const swap = JSON.parse(readFileSync(join(root, "reports", "procedures", "swap.json"), "utf8"));
if (!ev.all_passed || !swap.passed) throw new Error("model card: the eval report or the swap test has not passed");
const wname = ev.working.model.startsWith("claude-code:") ? "Claude Sonnet 5.5, run through Claude Code" : ev.working.model;
const swapRows = Object.entries(swap.per_run).map(([tag, r]) => `<tr><td>${tag === "ollama" ? "Local Ollama" : "Cloudflare Workers AI"}</td><td>${r.model}</td><td>${r.matches} of ${r.of} matched the test run</td></tr>`).join("");
const lines = ev.working.guarantees.map((g) => `<li>${g.claim}: ${g.count} of ${g.of}</li>`).join("");
const slat = (k, w) => `<div class="sl sl-${k}">${ICON[k]}${w}</div>`;
const glines = ev.working.guarantees.map((g) => `<div class="gl"><b>${g.count} of ${g.of}</b>${g.claim}</div>`).join("");
const cards = {
  "15-model": { body: `<h1 class="head">Swap the model, keep the pack</h1><div class="mc"><div><h3>The same 10 leads, scored through the pack</h3><table><tr><th>AI step pointed at</th><th>Model</th><th>Matched</th></tr>${swapRows.replaceAll("matched the test run", "")}</table></div><div><h3>Quality test: ${ev.working.calls / 3} made-up leads, 3 runs each, ${wname}</h3><div class="glines">${glines}</div></div></div><p class="note">The score can improve with a better model and harness. Every number is in the quality report.</p>` },
  "01-title": { body: `<span class="tag">Sample project, made-up data</span><h1>Lead to<br>CRM</h1><h2>An n8n workflow pack for Tallpine Studio (fictional)</h2><p>A form, an AI score, HubSpot, a Google Sheet, Slack and a confirmation email.</p><div class="pole"></div><div class="slats">${slat("hot", "Hot")}${slat("warm", "Warm")}${slat("cold", "Cold")}</div>` },
  "02-flow": { body: `<h1 class="head">What happens to each lead</h1><div class="flow"><div class="box">Lead form</div><div class="pt"></div><div class="box">n8n</div><div class="pt"></div><div class="box ai">AI scores it<br>Hot, Warm or Cold<br>and reads the details</div><div class="pt"></div><div class="col"><div class="box">HubSpot contact</div><div class="box">Google Sheet row</div><div class="box">Slack alert (Hot)</div><div class="box">Confirmation email</div></div></div><p class="small">Also in the pack: duplicates update one contact, spam is kept out, a 48-hour follow-up nudge, retries, a Failed leads tab and Replay.</p>` },
  "16-import": { body: `<h1 class="head">Imports into your own n8n</h1><p>All four workflows, one setup guide. Timed on a fresh n8n, each file imported with its own import command (the same pack as this video):</p><table><tr><th>Version</th><th>Four imports</th><th>Result</th><th>Settings check</th></tr>${rows}</table><p class="small">Timed on a fresh container by pack/tools/clean_import.py on ${imp.run_on}; made-up data.</p>` },
  "17-end": { cls: "on-bar", body: `<span class="tag">Sample project, made-up data</span><h1>Try it yourself</h1><p>The live demo and the setup guide are linked from this page.</p><div class="endl"><span>Live demo</span><span>Setup guide</span></div><p class="small">Built with Claude. Narration: AI voice. This is a sample, not client work.</p>` },
};
const browser = await chromium.launch({ channel: "chrome" });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const pg = await ctx.newPage();
for (const [name, c] of Object.entries(cards)) {
  const file = join(here, "cards", name + ".html");
  writeFileSync(file, page(c.body, c.cls ?? ""));
  await pg.goto("file://" + file);
  await pg.evaluate(() => document.fonts.ready);
  await pg.screenshot({ path: join(here, "stills", name + ".png") });
  console.log("card", name);
}
// the confirmation email, as Mailpit (local) shows it
const hits = await (await fetch("http://localhost:8025/api/v1/search?query=" + encodeURIComponent("to:aroha@ngataoutdoortours.example.com"))).json();
if (hits.messages_count > 0) {
  const id = hits.messages[hits.messages.length - 1].ID; // the first one, sent for the first form post
  const mp = await ctx.newPage();
  await mp.setViewportSize({ width: 1280, height: 800 });
  await mp.goto("http://localhost:8025/view/" + id);
  await mp.waitForTimeout(1500);
  await mp.screenshot({ path: join(here, "stills", "09-email.png") });
  console.log("mailpit email", id);
} else console.log("no Mailpit message for aroha@ngataoutdoortours.example.com");
await browser.close();
