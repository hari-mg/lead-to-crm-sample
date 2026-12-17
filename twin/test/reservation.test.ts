// The cap and the write ceiling are held with ONE conditional UPDATE before the model call, so many submits arriving together
// cannot all pass a read-then-act check. Neurons are trued up to the real cost afterwards; what is left over is given back.
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { neuronsFor } from "../src/core/neurons";
import { ModelGone, QuotaExceeded } from "../src/ports/model";
import { PRICES, answer, count, db, FakeModel, lead, makeApp, request, resetDb, submit } from "./helpers";

beforeEach(resetDb);

const usageRow = () => db().prepare("SELECT neurons, calls, writes FROM usage WHERE day = '2026-12-14'").first<{ neurons: number; calls: number; writes: number }>();
const withEnv = (t: ReturnType<typeof makeApp>, over: Record<string, string>, i: number) =>
  t.app.fetch(request("POST", "/api/leads", { sid: `sid-${i}`, ip: `198.51.100.${i + 1}` }, { ...lead({ email: `p${i}@x.example` }), turnstileToken: "ok" }), { ...env, ...over } as never);

describe("atomic reservation", () => {
  it("[twin.reserve] 12 submits at once against room for 4 leads: exactly 4 are processed, the rest get the recorded run, and the day's count stays inside the cap", async () => {
    const t = makeApp();
    const small = { DEMO_CAP_NEURONS: "10", CHECK_RESERVE_NEURONS: "0" }; // visitors' cap 10 Neurons; one lead holds 2.25
    const res = await Promise.all(Array.from({ length: 12 }, (_, i) => withEnv(t, small, i)));
    const bodies = await Promise.all(res.map((r) => r.json() as Promise<any>));
    const processed = res.filter((r) => r.status === 201).length;
    const turnedAway = bodies.filter((b) => b.cap_reached === true).length;
    expect(processed).toBe(4);
    expect(turnedAway).toBe(8);
    expect((t.primary as FakeModel).calls).toHaveLength(4);
    const u = (await usageRow())!;
    expect(u.neurons).toBeCloseTo(9, 2);
    expect(u.neurons).toBeLessThanOrEqual(10);
    expect(await count("SELECT COUNT(*) AS n FROM leads WHERE seeded = 0")).toBe(4);
    // a turned-away submit gives its visitor slot back
    expect(await count("SELECT COALESCE(SUM(count), 0) AS n FROM visitors")).toBe(4);
  });

  it("[twin.reserve] 12 submits at once against a write ceiling of 100: far fewer than 12 get through, and the rest are turned away with the busy answer", async () => {
    const t = makeApp();
    const res = await Promise.all(Array.from({ length: 12 }, (_, i) => withEnv(t, { DAILY_WRITE_CEILING: "100" }, i)));
    const accepted = res.filter((r) => r.status === 201).length;
    const busy = res.filter((r) => r.status === 503).length;
    expect(accepted).toBeGreaterThan(0);
    expect(accepted).toBeLessThanOrEqual(4); // each holds about 50 rows up front; without the hold all 12 would pass
    expect(accepted + busy).toBe(12);
  });

  it("[twin.reserve] the held Neurons are trued up to the real cost: a cheaper call leaves only what it cost, a dearer one is charged in full", async () => {
    const cheap = makeApp({ primary: new FakeModel("fake:primary", () => answer(), { inputTokens: 400, outputTokens: 50 }) }); // about 1.13 Neurons, less than the 2.25 held
    await submit(cheap);
    expect((await usageRow())!.neurons).toBeCloseTo(neuronsFor({ inputTokens: 400, outputTokens: 50 }, PRICES["fake:primary"]), 2);
    await resetDb();
    const dear = makeApp({ primary: new FakeModel("fake:primary", () => answer(), { inputTokens: 2000, outputTokens: 300 }) }); // about 6.15 Neurons, more than the 2.25 held
    await submit(dear);
    const u = (await usageRow())!;
    expect(u.neurons).toBeCloseTo(neuronsFor({ inputTokens: 2000, outputTokens: 300 }, PRICES["fake:primary"]), 2);
    expect(u.calls).toBe(1);
  });

  it("[twin.reserve] a quota answer gives everything back: no Neurons held, the visitor's slot returned, nothing saved", async () => {
    const t = makeApp({ primary: new FakeModel("fake:primary", () => new QuotaExceeded("3036: used up")) });
    const { status, body } = await submit(t);
    expect(status).toBe(200);
    expect(body.cap_reached).toBe(true);
    expect((await usageRow())!.neurons).toBe(0);
    expect(await count("SELECT COALESCE(SUM(count), 0) AS n FROM visitors")).toBe(0);
    expect(await count("SELECT COUNT(*) AS n FROM leads WHERE seeded = 0")).toBe(0);
  });

  it("[twin.reserve] a model that is gone on both models costs nothing and holds nothing afterwards", async () => {
    const t = makeApp({ primary: new FakeModel("fake:primary", () => new ModelGone("gone")), standby: new FakeModel("fake:standby", () => new ModelGone("gone")) });
    const { body } = await submit(t);
    expect(body.lead.status).toBe("needs_review");
    expect((await usageRow())!.neurons).toBe(0);
  });

  it("[twin.reserve] a refusal by the daily limit (429) holds nothing", async () => {
    const t = makeApp();
    for (let i = 1; i <= 10; i++) await submit(t, { email: `p${i}@x.example` });
    const before = (await usageRow())!.neurons;
    expect((await submit(t, { email: "p11@x.example" })).status).toBe(429);
    expect((await usageRow())!.neurons).toBeCloseTo(before, 5);
  });

  it("[twin.reserve] the write count after one lead is its real rows (the held rows are trued up), not the estimate on top", async () => {
    const t = makeApp();
    await submit(t);
    const w = (await usageRow())!.writes;
    expect(w).toBeGreaterThan(30);
    expect(w).toBeLessThan(60); // about 42 rows for one lead; holding 50 and then adding the real rows too would give about 92
  });
});
