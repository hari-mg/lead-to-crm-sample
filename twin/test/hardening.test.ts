// Audit fixes: the day rolling over mid-save, the body size limit, the public health report, session ids, the 429 wording, the meter's average.
import { beforeEach, describe, expect, it } from "vitest";
import { Timeout } from "../src/ports/model";
import { answer, count, db, FakeModel, get, lead, makeApp, request, resetDb, sidFor, submit } from "./helpers";

beforeEach(resetDb);

const D2 = "2026-12-15T10:00:00Z";
const post = (t: ReturnType<typeof makeApp>, body: string, headers: Record<string, string> = {}) =>
  t.call(new Request("https://demo.test/api/leads", { method: "POST", headers: { "content-type": "application/json", "CF-Connecting-IP": "203.0.113.7", "User-Agent": "T/1", cookie: `sid=${sidFor("sid-a")}`, ...headers }, body }));

describe("a lead saved across midnight UTC", () => {
  it("[twin.midnight] a row still dated yesterday is taken over by the same visitor sending the same email: a normal 200 'Updated existing lead', not a 500, and it shows on today's board", async () => {
    const t = makeApp({ start: D2 });
    await get(t, "/api/config"); // the new day's first request (the cleanup of old rows has run)
    // a request that began on the 14th lands its row after that cleanup: dated yesterday
    await db().prepare(
      `INSERT INTO leads (id, sid, seeded, name, email, email_key, company, message, status, day, created_at, updated_at)
       VALUES ('stale-1', ?, 0, 'Old', 'lucia@casaverde.example', 'lucia@casaverde.example', 'Co', 'old message long enough', 'scored', '2026-12-14', '2026-12-14T23:59:59Z', '2026-12-14T23:59:59Z')`,
    ).bind(sidFor("sid-a")).run();
    const { status, body } = await submit(t);
    expect(status).toBe(200);
    expect(body.duplicate).toBe(true);
    expect(body.message).toBe("Updated existing lead");
    expect(body.lead.id).toBe("stale-1");
    const board = await get(t, "/api/leads");
    expect(board.body.leads.some((l: any) => l.id === "stale-1")).toBe(true);
    expect((await db().prepare("SELECT day FROM leads WHERE id = 'stale-1'").first<any>()).day).toBe("2026-12-15");
  });

  it("[twin.midnight] a lead whose model call ends after 00:00 UTC is saved on the new day and is on the board", async () => {
    let t!: ReturnType<typeof makeApp>;
    t = makeApp({ start: "2026-12-14T23:59:58Z", primary: new FakeModel("fake:primary", () => { t.clock.now = new Date("2026-12-15T00:00:03Z"); return answer(); }) });
    const { status, body } = await submit(t);
    expect(status).toBe(201);
    expect(body.lead.name).toBe("Lucía Fernández");
    const board = await get(t, "/api/leads");
    expect(board.body.leads.some((l: any) => l.id === body.lead.id)).toBe(true);
  });
});

describe("body size limit", () => {
  it("[twin.body-limit] a body over 16 KiB is refused with 413 whether it says so in Content-Length or not, and nothing is saved", async () => {
    const t = makeApp();
    const big = JSON.stringify({ ...lead(), turnstileToken: "ok", pad: "x".repeat(20_000) });
    expect((await post(t, big)).status).toBe(413);
    expect((await post(t, big, { "content-length": "20100" })).status).toBe(413);
    expect(await count("SELECT COUNT(*) AS n FROM leads WHERE seeded = 0")).toBe(0);
  });

  it("[twin.body-limit] the limit counts bytes, not characters: 6,000 three-byte characters (about 18 KB, under 16,384 characters) is refused", async () => {
    const t = makeApp();
    const euros = JSON.stringify({ ...lead(), turnstileToken: "ok", pad: "€".repeat(6000) });
    expect(euros.length).toBeLessThan(16_384);
    expect(new TextEncoder().encode(euros).length).toBeGreaterThan(16_384);
    expect((await post(t, euros)).status).toBe(413);
  });

  it("[twin.body-limit] a Content-Length that claims too much is refused before the body is read (the body itself is small)", async () => {
    const t = makeApp();
    const small = JSON.stringify({ ...lead(), turnstileToken: "ok" });
    expect((await post(t, small, { "content-length": "50000" })).status).toBe(413);
  });

  it("[twin.body-limit] a normal form, and one just under the limit, are not refused for size", async () => {
    const t = makeApp();
    expect((await post(t, JSON.stringify({ ...lead(), turnstileToken: "ok" }))).status).toBe(201);
    const near = JSON.stringify({ ...lead({ email: "near@x.example" }), turnstileToken: "ok", pad: "x".repeat(15_000) });
    expect(new TextEncoder().encode(near).length).toBeLessThan(16_384);
    expect((await post(t, near)).status).toBe(201);
    const multi = JSON.stringify({ ...lead({ email: "multi@x.example", name: "Zoë Müller", message: "Büro für Gäste, Budget 9,000 dollars, start next month, I decide. ✓" }), turnstileToken: "ok" });
    const { status, body } = await (async () => { const r = await post(t, multi); return { status: r.status, body: (await r.json()) as any }; })();
    expect(status).toBe(201);
    expect(body.lead.name).toBe("Zoë Müller"); // the byte reader decodes UTF-8 whole
  });
});

describe("public health report", () => {
  const failing = () => new FakeModel("fake:primary", () => new Timeout("upstream said: secret-provider-wording"));

  it("[twin.health-detail] without the check key the last model error shows its kind, time and model, but not the provider's own text", async () => {
    const t = makeApp({ primary: failing() });
    await submit(t); // three timeouts are stored as events
    const { body, res } = await get(t, "/api/health");
    expect(body.last_model_error).toMatchObject({ kind: "timeout", model: "fake:primary" });
    expect(body.last_model_error.at).toMatch(/^2026-12-14T/);
    expect("detail" in body.last_model_error).toBe(false);
    expect(JSON.stringify(body)).not.toContain("secret-provider-wording");
    expect(res.status).toBe(200);
  });

  it("[twin.health-detail] a wrong key gets the same short report", async () => {
    const t = makeApp({ primary: failing() });
    await submit(t);
    const { body } = await get(t, "/api/health", {}, { "x-check-key": "wrong" });
    expect("detail" in body.last_model_error).toBe(false);
  });

  it("[twin.health-detail] with the check key the detail is included", async () => {
    const t = makeApp({ primary: failing() });
    await submit(t);
    const { body } = await get(t, "/api/health", {}, { "x-check-key": "test-check-key-not-real" });
    expect(body.last_model_error.detail).toContain("secret-provider-wording");
  });
});

describe("session ids", () => {
  const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  const sidOf = (res: Response) => /^sid=([^;]+)/.exec(res.headers.getSetCookie()[0] ?? "")?.[1];

  it("[twin.sid] a session id the client chose is ignored: the server sets a fresh UUID v4, and nothing is stored under the chosen value", async () => {
    const t = makeApp();
    for (const chosen of ["attacker-chosen-id", "1234", "A".repeat(40), "00000000-0000-1000-8000-000000000000", sidFor("x").toUpperCase()]) {
      const res = await t.call(new Request("https://demo.test/api/leads", {
        method: "POST",
        headers: { "content-type": "application/json", "CF-Connecting-IP": "203.0.113.9", "User-Agent": `T/${chosen}`, cookie: `sid=${chosen}` },
        body: JSON.stringify({ ...lead({ email: `${chosen.slice(0, 6).toLowerCase()}@x.example` }), turnstileToken: "ok" }),
      }));
      expect(res.status, chosen).toBe(201);
      const fresh = sidOf(res);
      expect(fresh, chosen).toMatch(UUID_V4);
      expect(fresh).not.toBe(chosen);
      expect(await count("SELECT COUNT(*) AS n FROM leads WHERE sid = ?", chosen)).toBe(0);
    }
  });

  it("[twin.sid] a session id the server minted is kept: no new cookie, and the visitor sees their own lead", async () => {
    const t = makeApp();
    const first = await t.call(request("GET", "/api/leads", {}));
    const minted = sidOf(first)!;
    expect(minted).toMatch(UUID_V4);
    const res = await t.call(new Request("https://demo.test/api/leads", { method: "POST", headers: { "content-type": "application/json", "CF-Connecting-IP": "203.0.113.7", "User-Agent": "T/1", cookie: `sid=${minted}` }, body: JSON.stringify({ ...lead(), turnstileToken: "ok" }) }));
    expect(res.status).toBe(201);
    expect(res.headers.getSetCookie()).toHaveLength(0);
    const board = await t.call(new Request("https://demo.test/api/leads", { headers: { cookie: `sid=${minted}` } }));
    expect(((await board.json()) as any).leads.some((l: any) => l.seeded === false)).toBe(true);
  });
});

describe("rate-limit wording and the meter", () => {
  it("[twin.rate-limit-words] the 429 does not promise 'tomorrow' (visitors east of UTC reset earlier by their own clock): it says 00:00 UTC and carries resets_at", async () => {
    const t = makeApp();
    for (let i = 1; i <= 10; i++) await submit(t, { email: `p${i}@x.example` });
    const { status, body } = await submit(t, { email: "p11@x.example" });
    expect(status).toBe(429);
    expect(body.message).not.toMatch(/tomorrow/i);
    expect(body.message).toMatch(/00:00 UTC/);
    expect(body.message).toMatch(/10 leads/);
    expect(body.resets_at).toBe("2026-12-15T00:00:00Z");
  });

  it("[twin.meter] leads_left averages the Neurons per LEAD: a lead that needed a retry costs 4.5, so the meter does not promise leads at 2.25", async () => {
    const calls: number[] = [];
    const t = makeApp({ primary: new FakeModel("fake:primary", () => (calls.push(1) === 1 ? "not json at all" : answer())) });
    const { body } = await submit(t);
    expect(body.lead.status).toBe("scored");
    const meter = (await get(t, "/api/leads")).body.budget;
    expect(meter.used).toBeCloseTo(4.5, 2); // two charged calls for one lead
    expect(meter.leads_left).toBe(Math.floor((1470 - 4.5) / 4.5));
  });

  it("[twin.meter] before any lead it uses the typical-lead estimate, and a turned-away submit does not count as a lead", async () => {
    const t = makeApp();
    expect((await get(t, "/api/leads")).body.budget.leads_left).toBe(Math.floor(1470 / 2.25));
    await db().prepare("INSERT OR REPLACE INTO usage (day, neurons, check_neurons, calls) VALUES ('2026-12-14', 1470, 0, 0)").run();
    expect((await submit(t)).body.cap_reached).toBe(true);
    expect(await count("SELECT COALESCE(SUM(count), 0) AS n FROM visitors")).toBe(0);
  });
});
