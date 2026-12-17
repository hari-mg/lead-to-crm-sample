// Screen tests for the live twin (SPEC 6.8 "The live twin" and the basics table, section 7).
// Run with the twin up:  (start the twin with the full command in twin/.dev.vars.example, which includes --infer-origin-from-routes false)  then  node --test e2e/
// Uses the Mac's installed Google Chrome through playwright-core (no browser download).
// They fail until the page is built (batch 3); the first test says so plainly.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";
import axe from "axe-core";

const BASE = process.env.BASE_URL ?? "http://localhost:8787";
const CHROME = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const WIDTHS = [390, 768, 1024, 1280, 1440, 1920];
const THEMES = ["light", "dark"];
const SHOTS = path.resolve(import.meta.dirname, "../../reports/screens");
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, f), "utf8")); } catch { return {}; } };
const labels = readJson("../src/labels.json");
const notInDemo = readJson("../src/not-in-demo.json");
const MARK = "Sample project, made-up data";

let browser;
before(async () => { browser = await chromium.launch({ executablePath: CHROME, headless: true }); });
after(async () => { await browser?.close(); });

async function open(o = {}) {
  const ctx = await browser.newContext({ viewport: { width: o.width ?? 1280, height: o.height ?? 900 }, colorScheme: o.theme ?? "light", timezoneId: o.tz ?? "UTC", ...(o.ctx ?? {}) });
  const page = await ctx.newPage();
  if (o.setup) await o.setup(page);
  await page.goto(BASE, { waitUntil: "networkidle" });
  return { ctx, page };
}
const mockLeads = (page, leads, extra = {}) => page.route("**/api/leads", (r) => r.request().method() === "GET"
  ? r.fulfill({ json: { leads, budget: { used: 10, cap: 1470, leads_left: 600 }, ...extra } }) : r.continue());

test("[ui.reachable] the twin answers at BASE_URL (build the page first)", async () => {
  const res = await fetch(BASE).catch((e) => { assert.fail(`nothing is serving ${BASE}: ${e.cause?.code ?? e.message}`); });
  assert.equal(res.status, 200);
});

for (const width of WIDTHS) for (const theme of THEMES) {
  test(`[ui.layout] ${width}px ${theme}: no sideways scroll, mark visible, form and board placed for the width; screenshot kept`, async () => {
    const { ctx, page } = await open({ width, theme });
    const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth }));
    assert.ok(m.sw <= m.iw, `page is ${m.sw}px wide in a ${m.iw}px window`);
    assert.ok(await page.getByTestId("sample-mark").isVisible());
    assert.match(await page.getByTestId("sample-mark").innerText(), new RegExp(MARK));
    const form = await page.getByTestId("form").boundingBox();
    const board = await page.getByTestId("board").boundingBox();
    if (width >= 1024) {
      assert.ok(board.x > form.x, "form on the left, board on the right");
      assert.equal(await page.locator("[data-testid=board] table").count(), 1, "a real table on wide screens");
      if (width === 1440) assert.ok(board.width >= 0.6 * width, `board is ${Math.round((board.width / width) * 100)}% of the width, needs 60%`);
    } else if (width <= 768) {
      assert.ok(board.y > form.y, "board below the form on a phone");
      assert.ok((await page.locator("[data-testid=board] [data-testid=lead-card]").count()) > 0, "cards on a phone");
    }
    fs.mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: path.join(SHOTS, `${width}-${theme}.png`), fullPage: true });
    await ctx.close();
  });
}

test("[ui.nav] every header link has an icon and a word", async () => {
  const { ctx, page } = await open();
  const links = page.locator("header nav a");
  assert.deepEqual(await links.allInnerTexts().then((t) => t.map((x) => x.trim())), ["Case study", "Code", "Video", "How it works"]);
  for (let i = 0; i < (await links.count()); i++) assert.equal(await links.nth(i).locator("svg").count(), 1, `link ${i} has no icon`);
  await ctx.close();
});

test("[ui.theme] System, Light and Dark: the switch sets the theme, remembers it, and System follows the device", async () => {
  const { ctx, page } = await open({ theme: "dark" });
  const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
  assert.equal(await theme(), "dark", "System follows a dark device");
  await page.getByTestId("theme-toggle").click();
  const first = await theme();
  await page.getByTestId("theme-toggle").click();
  const second = await theme();
  assert.notEqual(first, second);
  await page.reload();
  assert.equal(await theme(), second, "choice survives a reload");
  await ctx.close();
});

test("[ui.zoom] at 200% text size nothing overlaps or scrolls sideways", async () => {
  const { ctx, page } = await open({ width: 640 });
  await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
  const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth }));
  assert.ok(m.sw <= m.iw);
  await ctx.close();
});

test("[ui.names] board headings use the words of the names table", async () => {
  const { ctx, page } = await open();
  const heads = (await page.locator("[data-testid=board] th").allInnerTexts()).join(" | ");
  for (const k of ["reason", "owner", "source"]) assert.ok(heads.includes(labels[k]), `${labels[k]} missing from ${heads}`);
  await ctx.close();
});

test("[ui.help] 'How it works' explains every step and every status in words", async () => {
  const { ctx, page } = await open();
  await page.getByRole("link", { name: "How it works" }).click();
  const panel = page.getByTestId("how-it-works");
  for (const s of ["Received", "Checked", "Scored", "Spam check", "Duplicate check", "Saved to CRM", "Added to sheet", "Team alerted", "Lead emailed"]) assert.ok(await panel.getByText(s, { exact: false }).first().isVisible(), `step ${s}`);
  for (const s of [labels.hot, labels.warm, labels.cold, labels.needs_review, labels.spam, labels.duplicate]) assert.ok(await panel.getByText(s, { exact: false }).first().isVisible(), `status ${s}`);
  await ctx.close();
});

test("[ui.help] the 3-step hint shows on the first visit and stays hidden once closed", async () => {
  const { ctx, page } = await open();
  assert.ok(await page.getByTestId("first-visit-hint").isVisible());
  await page.getByTestId("first-visit-hint").getByRole("button", { name: /close|got it/i }).click();
  await page.reload();
  assert.equal(await page.getByTestId("first-visit-hint").count(), 0);
  await ctx.close();
});

test("[ui.d59] each feature the demo leaves out has its polite 'Not in this demo' line, worded from the features file", async () => {
  const { ctx, page } = await open();
  const lines = await page.getByTestId("not-in-demo").allInnerTexts();
  assert.equal(lines.length, Object.keys(notInDemo).length);
  for (const text of Object.values(notInDemo)) assert.ok(lines.some((l) => l.includes(text.split(".")[0])), text);
  await ctx.close();
});

test("[ui.flow] a sample lead is submitted in two clicks, shows score, reason and owner, and announces politely", async () => {
  const { ctx, page } = await open();
  await page.getByTestId("sample-hot").click();
  await page.getByTestId("submit").click();
  const row = page.getByTestId("lead-row").first();
  await row.waitFor();
  await row.filter({ hasText: new RegExp(labels.hot, "i") }).waitFor({ timeout: 10000 });
  assert.ok(await page.getByTestId("toast").isVisible());
  assert.equal(await page.locator("[aria-live=polite]").count() > 0, true);
  await row.click();
  const steps = await page.locator("[data-testid=lead-panel] li[data-step]").allInnerTexts();
  assert.ok(steps.length >= 9, "the side panel lists every step");
  await ctx.close();
});

test("[ui.turnstile] in managed mode the Cloudflare script is loaded, the widget is drawn with the site key, and its token is what the form sends", async () => {
  // Found live on 2026-12-16: the box's id "turnstile" is also window.turnstile (named access), so the loader thought the script was
  // already there, never loaded it, and every visitor saw "The bot check could not load". The server here is in fake mode, so the
  // config and Cloudflare's script are stubbed; no request leaves the machine.
  const SITE_KEY = "0x4" + "TESTKEY0000000000000"; // a stub; assembled so the file holds no whole key-shaped value
  let scriptRequests = 0, sentToken = null;
  const { ctx, page } = await open({ setup: async (p) => {
    await p.route("**/api/config", async (r) => { const json = await (await r.fetch()).json(); await r.fulfill({ json: { ...json, turnstile_mode: "managed", turnstile_site_key: SITE_KEY } }); });
    await p.route("https://challenges.cloudflare.com/turnstile/v0/api.js*", (r) => { scriptRequests++; return r.fulfill({ contentType: "text/javascript", body:
      "window.turnstile = { render(el, o) { window.__ts = o; setTimeout(() => o.callback('managed-token'), 20); return 'w1'; }, reset() { window.__tsReset = (window.__tsReset || 0) + 1; } };" }); });
    await p.route("**/api/leads", (r) => { if (r.request().method() === "POST") { sentToken = r.request().postDataJSON().turnstileToken; return r.fulfill({ status: 403, json: { error: "bot_check_failed", message: "stubbed" } }); } return r.continue(); });
  } });
  await page.waitForFunction(() => window.__ts, null, { timeout: 5000 });
  assert.equal(scriptRequests, 1, "the Cloudflare script is requested once");
  assert.equal(await page.evaluate(() => window.__ts.sitekey), SITE_KEY);
  await page.getByTestId("sample-hot").click();
  await page.getByTestId("submit").click();
  await page.waitForFunction(() => true);
  await page.waitForTimeout(300);
  assert.equal(sentToken, "managed-token", "the widget's token is sent, not the fake one");
  await ctx.close();
});

test("[ui.model-note] the page says which model the demo runs and which model the case study's scores are for; with no model in the config it says nothing", async () => {
  // Hari, 2026-12-17: published scores are Claude Sonnet 5.5's; the live demo runs a free Cloudflare model. The sentence is built from the
  // config's demo_model (the model the Worker really calls), so it cannot drift from the deployed setting.
  const free = await open({ setup: (p) => p.route("**/api/config", async (r) => { const json = await (await r.fetch()).json();
    await r.fulfill({ json: { ...json, demo_model: { name: "gpt-oss-20b", host: "Cloudflare Workers AI", free: true } } }); }) });
  const note = free.page.getByTestId("model-note");
  assert.equal((await note.innerText()).trim(),
    "This demo runs gpt-oss-20b, a free model on Cloudflare Workers AI. The scores in the case study are for Claude Sonnet 5.5, with this model's scores beside them.");
  assert.equal(await note.isVisible(), true);
  await free.ctx.close();

  const paid = await open({ setup: (p) => p.route("**/api/config", async (r) => { const json = await (await r.fetch()).json();
    await r.fulfill({ json: { ...json, demo_model: { name: "claude-sonnet-5-5", host: "Anthropic", free: false } } }); }) });
  assert.equal((await paid.page.getByTestId("model-note").innerText()).trim(), "This demo runs claude-sonnet-5-5 on Anthropic.");
  await paid.ctx.close();

  const none = await open({ setup: (p) => p.route("**/api/config", async (r) => { const json = await (await r.fetch()).json();
    delete json.demo_model; await r.fulfill({ json }); }) });
  assert.equal(await none.page.getByTestId("model-note").isVisible(), false, "no model in the config: no sentence, no empty gap");
  await none.ctx.close();
});

test("[ui.feedback] sending again says 'Updated existing lead'; a double tap sends one request; the form keeps its values on an error", async () => {
  const { ctx, page } = await open();
  let posts = 0;
  page.on("request", (r) => { if (r.method() === "POST" && r.url().includes("/api/leads")) posts++; });
  await page.getByTestId("sample-warm").click();
  await page.getByTestId("submit").dblclick();
  await page.getByTestId("lead-row").first().waitFor();
  assert.equal(posts, 1, "double tap must send one request");
  await page.getByTestId("submit").click();
  await page.getByTestId("toast").filter({ hasText: new RegExp(labels.duplicate) }).waitFor({ timeout: 10000 });
  await page.route("**/api/leads", (r) => r.request().method() === "POST" ? r.fulfill({ status: 400, json: { errors: { message: "Please write at least 20 characters." } } }) : r.continue());
  await page.getByLabel("Message").fill("short");
  await page.getByTestId("submit").click();
  assert.equal(await page.getByLabel("Message").inputValue(), "short");
  await page.getByTestId("message").filter({ hasText: /at least 20 characters/ }).waitFor({ timeout: 10000 });
  await ctx.close();
});

const PATHS = {
  "AI failed (Needs review)": [201, { lead: { id: "x", status: "needs_review", score: null, label: "Needs review", name: "A", email: "a@x.example", message: "m".repeat(30), steps: [] } }, /needs review|a person/i],
  "cap reached (recorded run)": [200, { cap_reached: true, message: "Today's AI budget is used up. Your lead was not processed. Here is a recorded run", resets_at: "2026-12-15T00:00:00Z", recorded_run: { label: "Recorded run", steps: [{ step: "Received", status: "done", detail: "", at: "2026-12-14T00:00:00Z" }] } }, /AI budget is used up/],
  "rate limited": [429, { error: "rate_limited", message: "You have sent 10 leads today. Try again tomorrow." }, /try again tomorrow/i],
  "bot check failed": [403, { error: "bot_check_failed", message: "We could not check you are a person. Please try again." }, /try again/i],
};
for (const [name, [status, json, re]] of Object.entries(PATHS)) {
  test(`[ui.unhappy] ${name}: a plain message and a next step`, async () => {
    const { ctx, page } = await open({ setup: (p) => p.route("**/api/leads", (r) => r.request().method() === "POST" ? r.fulfill({ status, json }) : r.continue()) });
    await page.getByTestId("sample-hot").click();
    await page.getByTestId("submit").click();
    await page.getByTestId("message").filter({ hasText: re }).waitFor({ timeout: 10000 });
    assert.ok(await page.getByTestId("message").getByRole("button").count() + await page.getByTestId("message").getByRole("link").count() > 0, "a next step to click");
    await ctx.close();
  });
}

test("[ui.unhappy] fetch failed: a plain message and a retry", async () => {
  const { ctx, page } = await open({ setup: (p) => p.route("**/api/leads", (r) => r.request().method() === "POST" ? r.abort() : r.continue()) });
  await page.getByTestId("sample-hot").click();
  await page.getByTestId("submit").click();
  await page.getByTestId("message").filter({ hasText: /could not reach|try again/i }).waitFor({ timeout: 10000 });
  await ctx.close();
});

test("[ui.states] loading skeleton, error, offline banner, slow network, long names and 50+ rows", async () => {
  // loading skeleton while the board is slow (a fresh, deliberately slow load; not waiting for network idle)

  const c2 = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const p2 = await c2.newPage();
  await p2.route("**/api/leads", async (r) => { await new Promise((s) => setTimeout(s, 1500)); r.continue(); });
  await p2.goto(BASE);
  assert.ok(await p2.getByTestId("skeleton").isVisible(), "skeleton while loading");
  await p2.getByTestId("lead-row").first().waitFor();
  // error
  await p2.route("**/api/leads", (r) => r.fulfill({ status: 500, body: "boom" }));
  await p2.reload();
  assert.ok(await p2.getByTestId("error-banner").isVisible());
  // offline
  await c2.setOffline(true);
  await p2.evaluate(() => window.dispatchEvent(new Event("offline")));
  assert.ok(await p2.getByTestId("offline-banner").isVisible());
  await c2.close();
  // long names and 50+ rows
  const many = Array.from({ length: 60 }, (_, i) => ({ id: `L${i}`, seeded: true, name: i === 0 ? "N".repeat(200) : `Person ${i}`, email: `p${i}@x.example`, company: "C".repeat(i === 0 ? 150 : 5), message: "m".repeat(60), score: "warm", status: "scored", label: "Warm", reason: "R".repeat(i === 0 ? 190 : 20), owner: "Maya", source: "website form", updated_at: "2026-12-14T00:00:00Z" }));
  const c3 = await open({ width: 390, setup: (p) => mockLeads(p, many) });
  const m = await c3.page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth }));
  assert.ok(m.sw <= m.iw, "long names and 60 rows must not push the page sideways");
  await c3.ctx.close();
});

test("[ui.timezone] times show in the visitor's own zone with the zone named, and the reset time too", async () => {
  const seen = {};
  for (const tz of ["Asia/Singapore", "America/New_York"]) {
    const { ctx, page } = await open({ tz, setup: (p) => mockLeads(p, [{ id: "L1", seeded: true, name: "A", email: "a@x.example", company: "", message: "m".repeat(30), score: "hot", status: "scored", label: "Hot", reason: "r", owner: "Maya", source: "website form", updated_at: "2026-12-14T12:00:00Z" }]) });
    seen[tz] = await page.getByTestId("board").innerText();
    assert.match(await page.getByTestId("budget-meter").innerText(), /reset/i);
    await ctx.close();
  }
  assert.match(seen["Asia/Singapore"], /20:00|8:00\s?pm/i);
  assert.match(seen["Asia/Singapore"], /SGT|GMT\+8|UTC\+8/);
  assert.match(seen["America/New_York"], /07:00|7:00\s?am/i);
  assert.match(seen["America/New_York"], /EST|GMT-5|UTC-5/);
});

test("[ui.keyboard] the whole path works from the keyboard and the focus is always visible", async () => {
  const { ctx, page } = await open();
  await page.keyboard.press("Tab");
  const seen = new Set();
  for (let i = 0; i < 40; i++) {
    const info = await page.evaluate(() => { const e = document.activeElement; const s = e && getComputedStyle(e); return { id: e?.dataset?.testid ?? e?.tagName, outline: s ? `${s.outlineStyle}${s.outlineWidth}${s.boxShadow}` : "" }; });
    assert.ok(!/^none0px.*none$/.test(info.outline) || info.id === "BODY", `no visible focus on ${info.id}`);
    seen.add(info.id);
    await page.keyboard.press("Tab");
  }
  for (const id of ["submit", "theme-toggle"]) assert.ok(seen.has(id), `${id} is not reachable by keyboard`);
  await ctx.close();
});

test("[ui.a11y] automated WCAG 2.1 AA scan finds nothing serious, light and dark, phone and laptop", async () => {
  for (const [width, theme] of [[390, "light"], [390, "dark"], [1280, "light"], [1280, "dark"]]) {
    // the page's CSP (correctly) blocks the scan's inline script, so the scan runs with the CSP bypassed
    const { ctx, page } = await open({ width, theme, ctx: { bypassCSP: true } });
    await page.addScriptTag({ content: axe.source });
    const result = await page.evaluate(() => window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] } }));
    const bad = result.violations.filter((v) => ["serious", "critical"].includes(v.impact)).map((v) => `${v.id} (${v.nodes.length})`);
    assert.deepEqual(bad, [], `${width}px ${theme}`);
    await ctx.close();
  }
});

test("[ui.a11y] touch targets are at least 44px on a phone", async () => {
  const { ctx, page } = await open({ width: 390 });
  const small = await page.evaluate(() => [...document.querySelectorAll("button, a, input, select, textarea, [role=button]")].filter((e) => e.offsetParent !== null).map((e) => ({ t: (e.dataset.testid ?? e.textContent ?? "").trim().slice(0, 20), r: e.getBoundingClientRect() })).filter((x) => x.r.height < 44 || x.r.width < 44).map((x) => x.t));
  assert.deepEqual(small, []);
  await ctx.close();
});

test("[ui.privacy] the page only talks to itself and Turnstile; no tracking", async () => {
  const hosts = new Set();
  const { ctx, page } = await open({ setup: (p) => { p.on("request", (r) => hosts.add(new URL(r.url()).host)); } });
  await ctx.close();
  const allowed = new Set([new URL(BASE).host, "challenges.cloudflare.com"]);
  for (const h of hosts) assert.ok(allowed.has(h), `unexpected request to ${h}`);
});

test("[ui.escaping] typed markup shows as text and never runs", async () => {
  const { ctx, page } = await open();
  let ran = false;
  await page.exposeFunction("pwned", () => { ran = true; });
  await page.getByLabel("Name").fill('<img src=x onerror="pwned()">');
  await page.getByLabel("Work email").fill("eve@x.example");
  await page.getByLabel("Message").fill('<script>pwned()</script> Budget 9,000 dollars, start next month, I decide.');
  await page.getByTestId("submit").click();
  await page.getByTestId("lead-row").first().waitFor();
  assert.equal(ran, false);
  assert.match(await page.getByTestId("lead-row").first().innerText(), /<img src=x/);
  await ctx.close();
});
