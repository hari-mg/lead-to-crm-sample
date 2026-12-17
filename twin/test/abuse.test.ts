import { beforeEach, describe, expect, it } from "vitest";
import { db, FakeModel, get, makeApp, request, resetDb, submit } from "./helpers";

beforeEach(resetDb);

const IP = "198.51.100.23";
const UA = "SecretBrowser/9.9 (unique-agent-string)";

describe("bot check, limits, privacy", () => {
  it("[twin.turnstile] a failed bot check is refused with a plain 'try again', nothing is saved and no model is called", async () => {
    const t = makeApp({ turnstile: false });
    const { status, body } = await submit(t);
    expect(status).toBe(403);
    expect(body.error).toBe("bot_check_failed");
    expect(body.message).toMatch(/try again/i);
    expect((t.primary as FakeModel).calls).toHaveLength(0);
    expect((await db().prepare("SELECT COUNT(*) AS n FROM leads WHERE seeded = 0").first<any>()).n).toBe(0);
  });

  it("[twin.turnstile] a missing token fails the same way", async () => {
    const t = makeApp();
    const { status, body } = await submit(t, {}, { token: "" });
    expect(status).toBe(403);
    expect(body.error).toBe("bot_check_failed");
  });

  it("[twin.rate-limit] 10 leads a day per visitor, the 11th is refused with a plain message; another browser is a different visitor", async () => {
    const t = makeApp();
    for (let i = 1; i <= 10; i++) expect((await submit(t, { email: `p${i}@x.example` }, { ip: IP, ua: UA })).status).toBe(201);
    const eleventh = await submit(t, { email: "p11@x.example" }, { ip: IP, ua: UA });
    expect(eleventh.status).toBe(429);
    expect(eleventh.body.error).toBe("rate_limited");
    expect(eleventh.body.message).toMatch(/tomorrow|resets/i);
    expect((await submit(t, { email: "q1@x.example" }, { ip: IP, ua: "OtherBrowser/1" })).status).toBe(201);
  });

  it("[twin.rate-limit] the count starts again on the next UTC day", async () => {
    const t = makeApp();
    for (let i = 1; i <= 10; i++) await submit(t, { email: `p${i}@x.example` }, { ip: IP, ua: UA });
    t.clock.now = new Date("2026-12-15T00:00:10Z");
    expect((await submit(t, { email: "p1@x.example" }, { ip: IP, ua: UA })).status).toBe(201);
  });

  it("[twin.privacy] no IP address or browser string is stored anywhere; the visitor key is a hash that changes daily", async () => {
    const t = makeApp();
    await submit(t, {}, { ip: IP, ua: UA });
    const tables = ["leads", "steps", "usage", "visitors", "model_events"];
    for (const table of tables) {
      const rows = (await db().prepare(`SELECT * FROM ${table}`).all()).results;
      const text = JSON.stringify(rows);
      expect(text, table).not.toContain(IP);
      expect(text, table).not.toContain("unique-agent-string");
    }
    const day1 = (await db().prepare("SELECT key FROM visitors").first<any>()).key;
    expect(day1).toMatch(/^[0-9a-f]{64}$/);
    t.clock.now = new Date("2026-12-15T08:00:00Z");
    await submit(t, { email: "next@x.example" }, { ip: IP, ua: UA });
    const keys = (await db().prepare("SELECT key FROM visitors").all<any>()).results.map((r: any) => r.key);
    expect(keys).toHaveLength(1); // yesterday's row is deleted
    expect(keys[0]).not.toBe(day1);
  });

  it("[twin.privacy] the only cookie is an anonymous session id, HttpOnly and SameSite", async () => {
    const t = makeApp();
    const res = await t.call(request("GET", "/api/leads", {}));
    const cookies = res.headers.getSetCookie();
    expect(cookies).toHaveLength(1);
    expect(cookies[0]).toMatch(/^sid=[A-Za-z0-9_-]{16,}/);
    expect(cookies[0]).toMatch(/HttpOnly/i);
    expect(cookies[0]).toMatch(/SameSite=Lax/i);
  });

  it("[twin.escaping] typed markup is stored as typed and sent as JSON with nosniff and a strict content policy, never as HTML", async () => {
    const t = makeApp();
    const evil = `<img src=x onerror=alert(1)><script>alert("x")</script> Budget 9,000 dollars, start next month.`;
    const { res, body } = await submit(t, { name: "<b>Eve</b>", message: evil });
    expect(res.headers.get("content-type")).toMatch(/application\/json/);
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("content-security-policy")).toMatch(/default-src 'self'/);
    expect(res.headers.get("content-security-policy")).not.toMatch(/unsafe-inline.*script|script.*unsafe-inline/);
    expect(body.lead.message).toBe(evil);
  });
});

describe("who sees what", () => {
  it("[twin.visitor-isolation] one visitor cannot list, open or see the steps of another's lead", async () => {
    const t = makeApp();
    const a = await submit(t, { email: "a@x.example" }, { sid: "sid-a" });
    const listB = await get(t, "/api/leads", { sid: "sid-b" });
    expect(listB.body.leads.some((l: any) => l.id === a.body.lead.id)).toBe(false);
    expect((await get(t, `/api/leads/${a.body.lead.id}`, { sid: "sid-b" })).status).toBe(404);
    expect((await get(t, `/api/leads/${a.body.lead.id}`, { sid: "sid-a" })).status).toBe(200);
  });

  it("[twin.visitor-isolation] a visitor with no session sees only the seeded leads, and seeds are readable by everyone", async () => {
    const t = makeApp();
    await submit(t, {}, { sid: "sid-a" });
    const anon = await get(t, "/api/leads", { sid: "" });
    expect(anon.body.leads.length).toBeGreaterThanOrEqual(12);
    expect(anon.body.leads.every((l: any) => l.seeded === true)).toBe(true);
    const seedId = anon.body.leads[0].id;
    expect((await get(t, `/api/leads/${seedId}`, { sid: "sid-b" })).status).toBe(200);
  });

  it("[twin.visitor-isolation] no route changes or deletes a lead other than by submitting the form", async () => {
    const t = makeApp();
    const a = await submit(t, {}, { sid: "sid-a" });
    for (const method of ["PUT", "PATCH", "DELETE"]) {
      const res = await t.call(request(method, `/api/leads/${a.body.lead.id}`, { sid: "sid-b" }, {}));
      expect([404, 405], method).toContain(res.status);
    }
    const seed = (await get(t, "/api/leads", { sid: "sid-b" })).body.leads[0];
    const res = await t.call(request("DELETE", `/api/leads/${seed.id}`, { sid: "sid-b" }));
    expect([404, 405]).toContain(res.status);
  });
});
