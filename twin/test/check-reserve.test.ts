// The 30 Neurons held back for the daily check (CHECK_RESERVE_NEURONS): visitors cannot spend them, the keyed check can. Each test
// here fails if the reserve is ignored (the older test of the same name only shows that the check works when visitors are at 1,470).
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { db, FakeModel, get, lead, makeApp, request, resetDb, submit } from "./helpers";

beforeEach(resetDb);

const KEY = { "x-check-key": "test-check-key-not-real" };
const setUsage = (neurons: number, checkNeurons: number) =>
  db().prepare("INSERT OR REPLACE INTO usage (day, neurons, check_neurons, calls) VALUES ('2026-12-14', ?, ?, 0)").bind(neurons, checkNeurons).run();
const visitor = (t: ReturnType<typeof makeApp>, over: Record<string, string>) =>
  t.app.fetch(request("POST", "/api/leads", { sid: "sid-r" }, { ...lead(), turnstileToken: "ok" }), { ...env, ...over } as never);

describe("check reserve", () => {
  it("[twin.check-reserve] visitors stop 30 Neurons short of the demo's 1,500: the last 30 stay for the check, which then scores", async () => {
    const t = makeApp();
    await setUsage(1468, 0); // 1,468 + one lead (2.25) would pass 1,470
    expect((await submit(t)).body.cap_reached).toBe(true);
    expect((t.primary as FakeModel).calls).toHaveLength(0);
    const { body } = await get(t, "/api/health", {}, KEY);
    expect(body.check).toMatchObject({ ok: true, score: "hot" });
    expect((t.primary as FakeModel).calls).toHaveLength(1);
    const u = await db().prepare("SELECT neurons, check_neurons FROM usage WHERE day = '2026-12-14'").first<any>();
    expect(u.neurons).toBe(1468); // the check's cost went to the reserve, not to the visitors' count
    expect(u.check_neurons).toBeCloseTo(2.25, 2);
  });

  it("[twin.check-reserve] the reserve is the setting CHECK_RESERVE_NEURONS: with 100 held back, visitors are stopped at 1,400 (not 1,470)", async () => {
    const t = makeApp();
    await setUsage(1396, 0);
    expect((await visitor(t, { CHECK_RESERVE_NEURONS: "100" })).status).toBe(201); // 1,396 + 2.25 fits under 1,400
    await resetDb();
    await setUsage(1398, 0);
    const refused = await visitor(t, { CHECK_RESERVE_NEURONS: "100" }); // 1,398 + 2.25 does not
    expect(refused.status).toBe(200);
    expect(((await refused.json()) as any).cap_reached).toBe(true);
    expect(((await (await visitor(t, {})).json()) as any).lead.status).toBe("scored"); // with the standard 30 held back, 1,398 still fits under 1,470
  });

  it("[twin.check-reserve] the check itself cannot go past its reserve: with 29 of the 30 used it refuses to score and spends nothing", async () => {
    const t = makeApp();
    await setUsage(0, 29);
    const { body } = await get(t, "/api/health", {}, KEY);
    expect(body.check).toMatchObject({ ok: false, error: "check_reserve_used" });
    expect(body.status).toBe("problem");
    expect((t.primary as FakeModel).calls).toHaveLength(0);
  });

  it("[twin.check-reserve] the check is not affected by the visitors' count, and visitors' spending never eats the reserve", async () => {
    const t = makeApp();
    for (let i = 1; i <= 3; i++) await submit(t, { email: `r${i}@x.example` });
    await setUsage(1470, 0);
    expect((await get(t, "/api/health", {}, KEY)).body.check.ok).toBe(true);
    expect((await get(t, "/api/leads")).body.budget.used).toBe(1470); // the meter shows visitors' use only
  });
});
