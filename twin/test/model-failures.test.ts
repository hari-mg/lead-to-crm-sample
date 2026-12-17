import { beforeEach, describe, expect, it } from "vitest";
import { BadOutput, ModelGone, QuotaExceeded, Timeout } from "../src/ports/model";
import { answer, count, db, FakeModel, get, GOOD_FIELDS, makeApp, resetDb, steady, submit } from "./helpers";

beforeEach(resetDb);

describe("when the model fails (SPEC section 4, step 3)", () => {
  it("[twin.fallback] a retired model (HTTP 410) switches that request to the standby, flags it, and the lead is still scored", async () => {
    const primary = new FakeModel("fake:primary", () => new ModelGone("HTTP 410, error 5028"));
    const standby = steady("hot", {}, "fake:standby");
    const t = makeApp({ primary, standby });
    const { status, body } = await submit(t);
    expect(status).toBe(201);
    expect(body.lead.score).toBe("hot");
    expect(body.lead.model_id).toBe("fake:standby");
    expect(primary.calls).toHaveLength(1); // a retired model is not retried
    expect(standby.calls).toHaveLength(1);
    expect(await count("SELECT COUNT(*) AS n FROM model_events WHERE kind = 'gone' AND model = 'fake:primary'")).toBe(1);
    expect(await count("SELECT COUNT(*) AS n FROM model_events WHERE kind = 'fallback'")).toBeGreaterThanOrEqual(1);
    expect((await get(t, "/api/health")).body.fallback_in_use).toBe(true);
  });

  it("[twin.fallback] if the standby is gone too, the lead is Needs review, not lost", async () => {
    const t = makeApp({
      primary: new FakeModel("fake:primary", () => new ModelGone("gone")),
      standby: new FakeModel("fake:standby", () => new ModelGone("gone")),
    });
    const { status, body } = await submit(t);
    expect(status).toBe(201);
    expect(body.lead.status).toBe("needs_review");
  });

  it("[twin.model-failed] a timeout is tried up to 3 times, then the lead is saved as Needs review and the team is alerted", async () => {
    const primary = new FakeModel("fake:primary", () => new Timeout("timed out"));
    const t = makeApp({ primary });
    const { status, body } = await submit(t);
    expect(status).toBe(201);
    expect(primary.calls).toHaveLength(3);
    expect(body.lead).toMatchObject({ status: "needs_review", score: null, label: "Needs review" });
    const steps = (await get(t, `/api/leads/${body.lead.id}`)).body.steps;
    const by = Object.fromEntries(steps.map((s: any) => [s.step, s.status]));
    expect(by["Scored"]).toBe("failed");
    expect(by["Team alerted"]).toBe("done");
    expect(await count("SELECT COUNT(*) AS n FROM leads WHERE seeded = 0")).toBe(1);
  });

  it("[twin.model-failed] two timeouts then an answer: scored, three calls", async () => {
    const primary = new FakeModel("fake:primary", (_r, n) => (n < 3 ? new Timeout("slow") : answer()));
    const t = makeApp({ primary });
    const { body } = await submit(t);
    expect(body.lead.status).toBe("scored");
    expect(primary.calls).toHaveLength(3);
  });

  it("[twin.fields-validation] an answer that is not valid gets exactly one more try", async () => {
    const primary = new FakeModel("fake:primary", (_r, n) => (n === 1 ? "I think this one is hot!" : answer()));
    const t = makeApp({ primary });
    const { body } = await submit(t);
    expect(body.lead.status).toBe("scored");
    expect(primary.calls).toHaveLength(2);
  });

  const planted: Record<string, string> = {
    "no JSON": "this lead is hot",
    "bad score": answer({ score: "lukewarm" }),
    "fields missing a key": answer({ fields: { company: null } }),
    "budget as text": answer({ fields: { ...GOOD_FIELDS, budget_usd: "12k" } }),
    "spam flag as text": answer({ spam_or_abuse: "no" }),
  };
  for (const [name, text] of Object.entries(planted)) {
    it(`[twin.fields-validation] twice "${name}": Needs review after exactly 2 calls, never a made-up score`, async () => {
      const primary = new FakeModel("fake:primary", () => text);
      const t = makeApp({ primary });
      const { body } = await submit(t);
      expect(body.lead).toMatchObject({ status: "needs_review", score: null });
      expect(primary.calls).toHaveLength(2);
    });
  }

  it("[twin.fields-validation] a BadOutput error from the adapter counts the same as an invalid answer", async () => {
    const primary = new FakeModel("fake:primary", () => new BadOutput("not JSON"));
    const t = makeApp({ primary });
    const { body } = await submit(t);
    expect(body.lead.status).toBe("needs_review");
    expect(primary.calls).toHaveLength(2);
  });

  it("[twin.cap] a quota error from the model plays the labelled recorded run and saves nothing", async () => {
    const t = makeApp({ primary: new FakeModel("fake:primary", () => new QuotaExceeded("daily free allocation used")) });
    const { status, body } = await submit(t);
    expect(status).toBe(200);
    expect(body.cap_reached).toBe(true);
    expect(await count("SELECT COUNT(*) AS n FROM leads WHERE seeded = 0")).toBe(0);
  });

  it("[twin.model-failed] every error is written to model_events so the daily check can see it", async () => {
    const t = makeApp({ primary: new FakeModel("fake:primary", () => new Timeout("slow")) });
    await submit(t);
    const kinds = (await db().prepare("SELECT DISTINCT kind FROM model_events").all<any>()).results.map((r: any) => r.kind);
    expect(kinds).toContain("timeout");
    const health = (await get(t, "/api/health")).body;
    expect(health.last_model_error.kind).toBe("timeout");
    expect(health.last_model_error.at).toMatch(/^2026-12-14T/);
  });
});
