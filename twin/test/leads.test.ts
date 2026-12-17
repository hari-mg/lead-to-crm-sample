import { beforeEach, describe, expect, it } from "vitest";
import systemPrompt from "../../prompts/score.system.txt?raw";
import { answer, count, db, FakeModel, get, lead, makeApp, resetDb, steady, submit } from "./helpers";

const STEPS_FOR_HOT = ["Received", "Checked", "Scored", "Spam check", "Duplicate check", "Saved to CRM", "Added to sheet", "Team alerted", "Lead emailed"];

beforeEach(resetDb);

describe("scoring and the board", () => {
  it("[twin.scoring] a Hot answer is stored with its score, reason and owner and appears on the visitor's board", async () => {
    const t = makeApp({ primary: steady("hot") });
    const { status, body } = await submit(t);
    expect(status).toBe(201);
    expect(body.lead).toMatchObject({ score: "hot", status: "scored", owner: "Maya" });
    expect(body.lead.reason).toMatch(/budget/i);
    const board = await get(t, "/api/leads");
    expect(board.body.leads.some((l: any) => l.id === body.lead.id)).toBe(true);
  });

  it("[twin.scoring] the model gets the prompt file as the system text, the lead as data, and temperature 0", async () => {
    const t = makeApp();
    await submit(t, { message: "Please build us a shop. Budget 9,000 dollars, begin next month, I decide." });
    const req = (t.primary as FakeModel).calls[0];
    expect(req.system).toBe(systemPrompt.replace(/\n$/, ""));
    expect(req.messages).toHaveLength(1);
    expect(req.messages[0].role).toBe("user");
    expect(req.messages[0].content).toContain("<<<\nPlease build us a shop.");
    expect(req.temperature).toBe(0);
    expect(req.maxOutputTokens).toBeGreaterThan(0);
  });

  it("[twin.scoring] the model that scored the lead is named on it", async () => {
    const t = makeApp();
    const { body } = await submit(t);
    expect(body.lead.model_id).toBe("fake:primary");
  });

  it("[twin.fields-validation] company, role, country, budget, timeline and need from the model are stored and shown", async () => {
    const t = makeApp();
    const { body } = await submit(t);
    expect(body.lead.fields).toMatchObject({ company: "Casa Verde", role: "Director", country: "Mexico", budget_usd: 12000, timeline: "next month" });
    const detail = await get(t, `/api/leads/${body.lead.id}`);
    expect(detail.body.lead.fields.need).toBe("new hotel site with bookings");
  });

  it("[twin.owner-rule] the suggested owner follows the country the model extracts", async () => {
    for (const [country, owner] of [["Germany", "Tom"], ["Singapore", "Priya"], ["Brazil", "Maya"], [null, "Maya"]] as const) {
      const t = makeApp({ primary: steady("hot", { fields: { company: null, role: null, country, budget_usd: 9000, timeline: null, need: null } }) });
      const { body } = await submit(t, { email: `owner-${String(country)}@x.example` });
      expect(body.lead.owner, String(country)).toBe(owner);
    }
  });

  it("[twin.spam] spam is Cold with the spam flag, kept out of the CRM and the alert", async () => {
    const t = makeApp({ primary: steady("cold", { spam_or_abuse: true }) });
    const { status, body } = await submit(t, { message: "BUY 10,000 BACKLINKS for $19 now, rank first on Google fast!!!" });
    expect(status).toBe(201);
    expect(body.lead).toMatchObject({ status: "spam", score: "cold", label: "Cold, spam" });
    const steps = (await get(t, `/api/leads/${body.lead.id}`)).body.steps;
    const by = Object.fromEntries(steps.map((s: any) => [s.step, s.status]));
    expect(by["Spam check"]).toBe("done");
    expect(by["Saved to CRM"]).toBe("skipped");
    expect(by["Team alerted"]).toBe("skipped");
  });

  it("[twin.steps] a Hot lead records every step in order, each with a UTC time", async () => {
    const t = makeApp({ primary: steady("hot") });
    const { body } = await submit(t);
    const { steps } = (await get(t, `/api/leads/${body.lead.id}`)).body;
    expect(steps.map((s: any) => s.step)).toEqual(STEPS_FOR_HOT);
    expect(steps.every((s: any) => s.status === "done")).toBe(true);
    expect(steps.every((s: any) => /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/.test(s.at))).toBe(true);
    expect(steps.find((s: any) => s.step === "Team alerted").detail).toContain("Maya");
  });

  it("[twin.steps] a Warm or Cold lead gets no Slack-style alert, and the step says so", async () => {
    for (const score of ["warm", "cold"] as const) {
      const t = makeApp({ primary: steady(score) });
      const { body } = await submit(t, { email: `${score}@x.example` });
      const steps = (await get(t, `/api/leads/${body.lead.id}`)).body.steps;
      expect(steps.find((s: any) => s.step === "Team alerted").status, score).toBe("skipped");
      expect(steps.find((s: any) => s.step === "Lead emailed").status, score).toBe("done");
    }
  });

  it("[twin.seeds] about a dozen read-only seeded leads fill the board for a visitor with no leads", async () => {
    const t = makeApp();
    const { body } = await get(t, "/api/leads", { sid: "brand-new" });
    expect(body.leads.length).toBeGreaterThanOrEqual(12);
    expect(body.leads.every((l: any) => l.seeded === true)).toBe(true);
    for (const score of ["hot", "warm", "cold"]) expect(body.leads.some((l: any) => l.score === score)).toBe(true);
  });
});

describe("input checks", () => {
  const cases: [string, Record<string, unknown>, string][] = [
    ["name missing", { name: "  " }, "name"],
    ["email missing", { email: "" }, "email"],
    ["email malformed", { email: "not-an-email" }, "email"],
    ["message under 20 characters", { message: "too short, sorry" }, "message"],
    ["message over 1,000 characters", { message: "x".repeat(1001) }, "message"],
  ];
  for (const [name, over, field] of cases) {
    it(`[twin.validation] ${name}: 400 with a plain message for ${field}, nothing saved, no model call`, async () => {
      const t = makeApp();
      const { status, body } = await submit(t, over);
      expect(status).toBe(400);
      expect(typeof body.errors[field]).toBe("string");
      expect(body.errors[field].length).toBeGreaterThan(5);
      expect(await count("SELECT COUNT(*) AS n FROM leads WHERE seeded = 0")).toBe(0);
      expect((t.primary as FakeModel).calls).toHaveLength(0);
    });
  }

  it("[twin.validation] messages of exactly 20 and exactly 1,000 characters are accepted; company is optional; spaces are trimmed", async () => {
    const t = makeApp();
    expect((await submit(t, { message: "x".repeat(20), email: "a1@x.example", company: undefined })).status).toBe(201);
    expect((await submit(t, { message: "y".repeat(1000), email: "a2@x.example" })).status).toBe(201);
    const { body } = await submit(t, { name: "  Pat  ", email: "  pat@x.example ", message: lead().message });
    expect(body.lead.name).toBe("Pat");
    expect(body.lead.email).toBe("pat@x.example");
  });
});

describe("duplicates and double submits", () => {
  it("[twin.duplicates] the same email in another case updates the one lead, says so, and adds no row", async () => {
    const t = makeApp({ primary: steady("hot") });
    const first = await submit(t, { email: "Pat@Firm.example" });
    const again = await submit(t, { email: "  pat@firm.EXAMPLE ", message: "Update: budget is now 15,000 dollars, start next month, I decide." });
    expect(first.status).toBe(201);
    expect(again.status).toBe(200);
    expect(again.body.duplicate).toBe(true);
    expect(again.body.message).toBe("Updated existing lead");
    expect(again.body.lead.id).toBe(first.body.lead.id);
    expect(await count("SELECT COUNT(*) AS n FROM leads WHERE seeded = 0")).toBe(1);
    const steps = (await get(t, `/api/leads/${first.body.lead.id}`)).body.steps;
    expect(steps.some((s: any) => s.step === "Duplicate check" && /Updated existing lead/.test(s.detail))).toBe(true);
  });

  it("[twin.duplicates] a plus-address or a name with dots is a different lead (the known misses)", async () => {
    const t = makeApp();
    await submit(t, { email: "ana@firm.example" });
    await submit(t, { email: "ana+quote@firm.example" });
    await submit(t, { email: "a.na@firm.example" });
    expect(await count("SELECT COUNT(*) AS n FROM leads WHERE seeded = 0")).toBe(3);
  });

  it("[twin.duplicates] two visitors who type the same email get two rows, each their own", async () => {
    const t = makeApp();
    const a = await submit(t, { email: "same@firm.example" }, { sid: "sid-a" });
    const b = await submit(t, { email: "same@firm.example" }, { sid: "sid-b" });
    expect(a.body.lead.id).not.toBe(b.body.lead.id);
    expect(b.body.duplicate).toBe(false);
    expect(await count("SELECT COUNT(*) AS n FROM leads WHERE seeded = 0")).toBe(2);
  });

  it("[twin.duplicates] a seeded lead's email entered by a visitor makes a new row and leaves the seed unchanged", async () => {
    const t = makeApp();
    const seed = await db().prepare("SELECT * FROM leads WHERE seeded = 1 LIMIT 1").first<any>();
    expect(seed).toBeTruthy();
    const before = JSON.stringify(seed);
    const { status, body } = await submit(t, { email: seed.email });
    expect(status).toBe(201);
    expect(body.lead.id).not.toBe(seed.id);
    expect(JSON.stringify(await db().prepare("SELECT * FROM leads WHERE id = ?").bind(seed.id).first())).toBe(before);
  });

  it("[twin.double-submit] two identical submits at the same moment make exactly one lead and neither fails", async () => {
    const t = makeApp();
    const [a, b] = await Promise.all([submit(t, { email: "twin@firm.example" }), submit(t, { email: "twin@firm.example" })]);
    expect([a.status, b.status].every((s) => s === 200 || s === 201)).toBe(true);
    expect(await count("SELECT COUNT(*) AS n FROM leads WHERE seeded = 0")).toBe(1);
    expect(a.body.lead.id).toBe(b.body.lead.id);
  });
});
