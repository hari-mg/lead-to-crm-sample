// The twin shares its Cloudflare account's 100,000 D1 rows-written a day with other apps, so it keeps to its own per-day write ceiling
// (DAILY_WRITE_CEILING, default 5000): POST /api/leads reads today's counter first and, once it is reached, turns the call away without writing.
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { count, db, FakeModel, get, lead, makeApp, request, resetDb, submit } from "./helpers";

beforeEach(resetDb);

const setWrites = (day: string, writes: number) =>
  db().prepare("INSERT OR REPLACE INTO usage (day, neurons, check_neurons, calls, writes) VALUES (?, 0, 0, 0, ?)").bind(day, writes).run();
const writesToday = async () => (await db().prepare("SELECT writes FROM usage WHERE day = '2026-12-14'").first<{ writes: number }>())?.writes ?? 0;
const tableCounts = async () => ({
  leads: await count("SELECT COUNT(*) AS n FROM leads"),
  steps: await count("SELECT COUNT(*) AS n FROM steps"),
  visitors: await count("SELECT COUNT(*) AS n FROM visitors"),
  events: await count("SELECT COUNT(*) AS n FROM model_events"),
  usage: await db().prepare("SELECT * FROM usage ORDER BY day").all(),
});
const withCeiling = (t: ReturnType<typeof makeApp>, ceiling: string, body: Record<string, unknown>, sid = "sid-a") =>
  t.app.fetch(request("POST", "/api/leads", { sid }, { ...lead(), turnstileToken: "ok", ...body }), { ...env, DAILY_WRITE_CEILING: ceiling } as never);

describe("write ceiling on a shared account", () => {
  it("[twin.write-ceiling] at the ceiling, Submit is turned away with a plain 503, and nothing is written or spent", async () => {
    const t = makeApp();
    await setWrites("2026-12-14", 5000);
    const before = await tableCounts();
    const { status, body, res } = await submit(t);
    expect(status).toBe(503);
    expect(body.error).toBe("busy_today");
    expect(body.message).toMatch(/not processed/i);
    expect(body.resets_at).toBe("2026-12-15T00:00:00Z");
    expect(res.headers.get("retry-after")).toMatch(/^\d+$/);
    expect((t.primary as FakeModel).calls).toHaveLength(0);
    expect(await tableCounts()).toEqual(before);
  });

  it("[twin.write-ceiling] one row under the ceiling the lead is still processed, and its rows are added to the counter", async () => {
    const t = makeApp();
    await setWrites("2026-12-14", 4999);
    expect((await submit(t)).status).toBe(201);
    expect(await writesToday()).toBeGreaterThan(5000);
  });

  it("[twin.write-ceiling] the ceiling is a setting: with 100 it fills up after a few leads, then every call is turned away without a write", async () => {
    const t = makeApp();
    let accepted = 0;
    let refused: Response | null = null;
    for (let i = 1; i <= 20 && !refused; i++) {
      const res = await withCeiling(t, "100", { email: `w${i}@x.example` });
      if (res.status === 201) accepted++; else refused = res;
    }
    expect(accepted).toBeGreaterThan(0);
    expect(accepted).toBeLessThan(20);
    expect(refused?.status).toBe(503);
    expect(await writesToday()).toBeGreaterThanOrEqual(100);
    const before = await tableCounts();
    expect((await withCeiling(t, "100", { email: "late@x.example" })).status).toBe(503);
    expect(await tableCounts()).toEqual(before);
  });

  it("[twin.write-ceiling] the counter is per UTC day: a new day starts at zero", async () => {
    const t = makeApp();
    await setWrites("2026-12-14", 5000);
    expect((await submit(t)).status).toBe(503);
    t.clock.now = new Date("2026-12-15T00:00:10Z");
    expect((await submit(t)).status).toBe(201);
  });

  it("[twin.write-ceiling] a bad form or a failed bot check never reaches the counter's write (they are refused first, also without a write)", async () => {
    const t = makeApp({ turnstile: false });
    const before = await tableCounts();
    expect((await submit(t, { name: "" })).status).toBe(400);
    expect((await submit(t)).status).toBe(403);
    expect(await tableCounts()).toEqual(before);
  });

  it("[twin.write-ceiling] reads write nothing: the board, the detail, the config and the health report leave every table as it was", async () => {
    const t = makeApp();
    const before = await tableCounts();
    const board = await get(t, "/api/leads");
    await get(t, `/api/leads/${board.body.leads[0].id}`);
    await get(t, "/api/config");
    await get(t, "/api/health");
    expect(await tableCounts()).toEqual(before);
  });

  it("[twin.write-ceiling] the health report shows the writes counted today, the ceiling and whether it is reached", async () => {
    const t = makeApp();
    await setWrites("2026-12-14", 5000);
    const { body } = await get(t, "/api/health");
    expect(body).toMatchObject({ writes_today: 5000, write_ceiling: 5000, write_ceiling_reached: true });
  });
});
