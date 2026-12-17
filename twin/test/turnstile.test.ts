// The real bot check (src/turnstile.ts), with fetch stubbed: no test here reaches the network.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FAKE_PASS_TOKEN, verifyTurnstile } from "../src/turnstile";

const req = (url: string) => new Request(url, { method: "POST", headers: { "CF-Connecting-IP": "203.0.113.5" } });
const env = (over: Record<string, string> = {}) => ({ DB: {} as never, ...over });
let fetchSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  fetchSpy = vi.spyOn(globalThis, "fetch");
});
afterEach(() => vi.restoreAllMocks());

describe("Turnstile check", () => {
  it("[twin.turnstile-real] TURNSTILE_MODE=fake accepts the test token on a localhost address only", async () => {
    for (const url of ["http://localhost:8787/api/leads", "http://127.0.0.1:8787/api/leads", "http://[::1]:8787/api/leads", "http://dev.localhost:8787/api/leads"]) {
      expect(await verifyTurnstile(FAKE_PASS_TOKEN, env({ TURNSTILE_MODE: "fake" }), req(url)), url).toBe(true);
    }
    expect(await verifyTurnstile("anything-else", env({ TURNSTILE_MODE: "fake" }), req("http://localhost:8787/api/leads"))).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("[twin.turnstile-real] TURNSTILE_MODE=fake does NOT work on a public host: the test token is refused, even when a real secret is set", async () => {
    for (const url of ["https://lead-to-crm.example.com/api/leads", "https://localhost.example.com/api/leads", "https://evil-localhost/api/leads"]) {
      expect(await verifyTurnstile(FAKE_PASS_TOKEN, env({ TURNSTILE_MODE: "fake", TURNSTILE_SECRET: "s" }), req(url)), url).toBe(false);
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("[twin.turnstile-real] with no TURNSTILE_SECRET the real check fails closed, without calling Cloudflare", async () => {
    expect(await verifyTurnstile("some-token", env(), req("https://demo.test/api/leads"))).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("[twin.turnstile-real] an empty token fails without calling Cloudflare", async () => {
    expect(await verifyTurnstile("", env({ TURNSTILE_SECRET: "s" }), req("https://demo.test/api/leads"))).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("[twin.turnstile-real] only an answer with success:true passes (and the secret and token are sent to siteverify)", async () => {
    fetchSpy.mockImplementation(async () => new Response(JSON.stringify({ success: true })));
    expect(await verifyTurnstile("tok", env({ TURNSTILE_SECRET: "sec" }), req("https://demo.test/api/leads"))).toBe(true);
    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://challenges.cloudflare.com/turnstile/v0/siteverify");
    const sent = String(init.body);
    expect(sent).toContain("secret=sec");
    expect(sent).toContain("response=tok");
  });

  it("[twin.turnstile-real] an answer without success:true is refused: false, missing, the string 'true', an error body, a non-OK status", async () => {
    const answers: Response[] = [
      new Response(JSON.stringify({ success: false, "error-codes": ["invalid-input-response"] })),
      new Response(JSON.stringify({})),
      new Response(JSON.stringify({ success: "true" })),
      new Response("<html>not json</html>"),
      new Response(JSON.stringify({ success: true }), { status: 500 }),
    ];
    for (const a of answers) {
      fetchSpy.mockImplementationOnce(async () => a);
      expect(await verifyTurnstile("tok", env({ TURNSTILE_SECRET: "sec" }), req("https://demo.test/api/leads"))).toBe(false);
    }
  });

  it("[twin.turnstile-real] a network error (or a timeout) fails closed", async () => {
    fetchSpy.mockImplementation(async () => { throw new TypeError("fetch failed"); });
    expect(await verifyTurnstile("tok", env({ TURNSTILE_SECRET: "sec" }), req("https://demo.test/api/leads"))).toBe(false);
    fetchSpy.mockImplementation(async () => { throw new DOMException("The operation timed out", "TimeoutError"); });
    expect(await verifyTurnstile("tok", env({ TURNSTILE_SECRET: "sec" }), req("https://demo.test/api/leads"))).toBe(false);
  });
});
