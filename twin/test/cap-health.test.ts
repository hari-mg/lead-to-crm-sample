import { beforeEach, describe, expect, it } from "vitest";
import { answer, count, db, FakeModel, get, makeApp, request, resetDb, steady, submit } from "./helpers";

beforeEach(resetDb);

const setUsage = (day: string, neurons: number, checkNeurons = 0) =>
  db().prepare("INSERT OR REPLACE INTO usage (day, neurons, check_neurons, calls) VALUES (?, ?, ?, 0)").bind(day, neurons, checkNeurons).run();

describe("daily cap and recorded run", () => {
  it("[twin.cap] at the cap, Submit plays the labelled recorded run, says when it resets, spends nothing and saves nothing", async () => {
    const t = makeApp();
    await setUsage("2026-12-14", 1470);
    const { status, body } = await submit(t);
    expect(status).toBe(200);
    expect(body.cap_reached).toBe(true);
    expect(body.message).toMatch(/^Today's AI budget is used up\. Your lead was not processed\. Here is a recorded run/);
    expect(body.resets_at).toBe("2026-12-15T00:00:00Z");
    expect(body.recorded_run.label).toMatch(/recorded/i);
    expect(body.recorded_run.steps.length).toBeGreaterThan(0);
    expect((t.primary as FakeModel).calls).toHaveLength(0);
    expect(await count("SELECT COUNT(*) AS n FROM leads WHERE seeded = 0")).toBe(0);
  });

  it("[twin.cap] with room left the lead is processed (the visitors' cap is 1,470 of the 1,500)", async () => {
    const t = makeApp();
    await setUsage("2026-12-14", 1400);
    expect((await submit(t)).status).toBe(201);
  });

  it("[twin.cap] the 30 Neurons held back for the daily check are not available to visitors", async () => {
    const t = makeApp();
    await setUsage("2026-12-14", 1469.5);
    expect((await submit(t)).body.cap_reached).toBe(true);
  });

  it("[twin.cap] each call's token usage is added to the day's count in D1", async () => {
    const t = makeApp();
    await submit(t);
    const row = await db().prepare("SELECT neurons, calls FROM usage WHERE day = '2026-12-14'").first<any>();
    expect(row.neurons).toBeCloseTo(2.25, 2); // 800 in + 100 out at the fake model's granite price
    expect(row.calls).toBe(1);
  });

  it("[twin.cap] the budget meter reports used, cap and leads left", async () => {
    const t = makeApp();
    await submit(t);
    const { body } = await get(t, "/api/leads");
    expect(body.budget.cap).toBe(1470);
    expect(body.budget.used).toBeCloseTo(2.25, 2);
    expect(body.budget.leads_left).toBe(Math.floor((1470 - 2.25) / 2.25));
  });
});

describe("daily reset without a cron trigger", () => {
  it("[twin.reset] a visitor's leads from yesterday are not shown today and are deleted at the first request", async () => {
    const t = makeApp();
    await submit(t);
    t.clock.now = new Date("2026-12-15T00:00:05Z");
    const board = await get(t, "/api/leads");
    expect(board.body.leads.every((l: any) => l.seeded === true)).toBe(true);
    expect(await count("SELECT COUNT(*) AS n FROM leads WHERE seeded = 0")).toBe(0);
    expect(await count("SELECT COUNT(*) AS n FROM steps WHERE lead_id NOT IN (SELECT id FROM leads)")).toBe(0);
  });

  it("[twin.reset] a day with no visitors in between still ends with the old rows gone", async () => {
    const t = makeApp();
    await submit(t);
    t.clock.now = new Date("2026-12-17T09:00:00Z");
    await get(t, "/api/health");
    expect(await count("SELECT COUNT(*) AS n FROM leads WHERE seeded = 0")).toBe(0);
  });

  it("[twin.reset] seeded leads survive the reset and the new day's budget starts at zero", async () => {
    const t = makeApp();
    await setUsage("2026-12-14", 1470);
    const seeds = await count("SELECT COUNT(*) AS n FROM leads WHERE seeded = 1");
    t.clock.now = new Date("2026-12-15T00:00:01Z");
    expect((await submit(t)).status).toBe(201);
    expect(await count("SELECT COUNT(*) AS n FROM leads WHERE seeded = 1")).toBe(seeds);
  });
});

describe("health report", () => {
  it("[twin.health] without the check key: database reachable, today's budget, no model call", async () => {
    const t = makeApp();
    await submit(t);
    const before = (t.primary as FakeModel).calls.length;
    const { status, body } = await get(t, "/api/health");
    expect(status).toBe(200);
    expect(body).toMatchObject({ database: true, fallback_in_use: false, last_model_error: null });
    expect(body.budget_used).toBeCloseTo(2.25, 2);
    expect(body.last_success_at).toMatch(/^2026-12-14T/);
    expect(body.check).toBeUndefined();
    expect((t.primary as FakeModel).calls).toHaveLength(before);
  });

  it("[twin.health] a wrong check key is treated as no key: no model call", async () => {
    const t = makeApp();
    await get(t, "/api/health", {}, { "x-check-key": "wrong" });
    expect((t.primary as FakeModel).calls).toHaveLength(0);
  });

  it("[twin.health] with the check key it scores one fixed lead from the reserve, not from the visitors' budget, and shows it nowhere", async () => {
    const t = makeApp();
    const { body } = await get(t, "/api/health", {}, { "x-check-key": "test-check-key-not-real" });
    expect((t.primary as FakeModel).calls).toHaveLength(1);
    expect(body.check).toMatchObject({ ok: true, score: "hot" });
    const u = await db().prepare("SELECT neurons, check_neurons FROM usage WHERE day = '2026-12-14'").first<any>();
    expect(u.neurons).toBe(0);
    expect(u.check_neurons).toBeCloseTo(2.25, 2);
    const board = await get(t, "/api/leads");
    expect(board.body.leads.every((l: any) => l.seeded === true)).toBe(true);
    expect(board.body.budget.used).toBe(0);
  });

  it("[twin.health] the check works even when visitors have used their whole share", async () => {
    const t = makeApp();
    await setUsage("2026-12-14", 1470);
    const { body } = await get(t, "/api/health", {}, { "x-check-key": "test-check-key-not-real" });
    expect(body.check.ok).toBe(true);
  });

  it("[twin.health] a stored model error, the fallback in use, or a check lead that does not score is reported as a problem", async () => {
    const gone = Object.assign(new Error("gone"), {});
    const bad = makeApp({ primary: new FakeModel("fake:primary", () => "not json at all") });
    const r1 = await get(bad, "/api/health", {}, { "x-check-key": "test-check-key-not-real" });
    expect(r1.body.check.ok).toBe(false);
    expect(r1.body.status).toBe("problem");

    const { ModelGone } = await import("../src/ports/model");
    await resetDb();
    const t = makeApp({ primary: new FakeModel("fake:primary", () => new ModelGone("gone")) });
    const r2 = await get(t, "/api/health", {}, { "x-check-key": "test-check-key-not-real" });
    expect(r2.body.fallback_in_use).toBe(true);
    expect(r2.body.last_model_error.kind).toBe("gone");
    expect(r2.body.status).toBe("problem");
    void gone;
  });

  it("[twin.health] a healthy day reports ok", async () => {
    const t = makeApp();
    const { body } = await get(t, "/api/health", {}, { "x-check-key": "test-check-key-not-real" });
    expect(body.status).toBe("ok");
  });
});
