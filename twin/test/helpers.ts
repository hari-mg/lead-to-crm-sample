// Test helpers: a fake ChatModel with scripted answers, an app built with injected clock, bot check and sleep,
// and small request builders. Nothing here calls the network or spends a Neuron.
import { env } from "cloudflare:workers";
import { createApp } from "../src/app";
import type { ChatModel, ChatRequest, ChatResult } from "../src/ports/model";

export const GOOD_FIELDS = {
  company: "Casa Verde", role: "Director", country: "Mexico", budget_usd: 12000,
  timeline: "next month", need: "new hotel site with bookings",
};

export function answer(over: Record<string, unknown> = {}): string {
  return JSON.stringify({
    score: "hot",
    reason: "Clear site project, US$12,000 budget, starts next month, owner decides.",
    fields: GOOD_FIELDS,
    spam_or_abuse: false,
    ...over,
  });
}

type Script = (req: ChatRequest, callNumber: number) => string | Error;

export class FakeModel implements ChatModel {
  calls: ChatRequest[] = [];
  constructor(
    readonly id: string,
    private script: Script,
    private tokens = { inputTokens: 800, outputTokens: 100 },
  ) {}
  async chat(req: ChatRequest): Promise<ChatResult> {
    this.calls.push(req);
    const r = this.script(req, this.calls.length);
    if (r instanceof Error) throw r;
    return { text: r, usage: this.tokens, latencyMs: 5 };
  }
}

export const steady = (score: "hot" | "warm" | "cold" = "hot", over: Record<string, unknown> = {}, id = "fake:primary") =>
  new FakeModel(id, () => answer({ score, ...over }));

export const PRICES = {
  "fake:primary": { in: 0.017, out: 0.112, read: "2026-12-12", url: "test" }, // granite's price: 800 in + 100 out = 2.25 Neurons
  "fake:standby": { in: 0.017, out: 0.112, read: "2026-12-12", url: "test" },
};

export const DAY1 = "2026-12-14T10:00:00Z";

export function makeApp(o: {
  primary?: ChatModel; standby?: ChatModel; turnstile?: boolean | ((token: string) => boolean); start?: string;
} = {}) {
  const clock = { now: new Date(o.start ?? DAY1) };
  const primary = o.primary ?? steady("hot");
  const standby = o.standby ?? steady("hot", {}, "fake:standby");
  const app = createApp({
    models: () => ({ primary, standby }),
    verifyTurnstile: async (token: string) => (typeof o.turnstile === "function" ? o.turnstile(token) : (o.turnstile ?? true) && token !== ""),
    now: () => clock.now,
    sleep: async () => {},
    prices: PRICES,
  });
  const call = (req: Request) => app.fetch(req, env as never);
  return { app, call, clock, primary, standby };
}

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
/**
 * The server accepts only session ids it minted (lowercase UUID v4). The tests name their visitors ("sid-a", "sid-b"), so a name is
 * turned into a fixed UUID-shaped id: the same name is always the same visitor, and different names are different visitors.
 * A value that already is a UUID v4 is sent as it is.
 */
export function sidFor(name: string): string {
  if (UUID_V4.test(name)) return name;
  const lane = (seed: number) => { let h = seed >>> 0; for (const c of name) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; return h.toString(16).padStart(8, "0"); };
  const hex = [0x811c9dc5, 0x01000193, 0x9e3779b9, 0x85ebca6b].map(lane).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export type Who = { sid?: string; ip?: string; ua?: string; token?: string };

export function lead(over: Record<string, unknown> = {}) {
  return {
    name: "Lucía Fernández", email: "lucia@casaverde.example", company: "Casa Verde",
    message: "We need a new website with bookings. Budget 12,000 dollars, start next month, I decide.", ...over,
  };
}

export function request(method: string, path: string, who: Who = {}, body?: unknown, headers: Record<string, string> = {}) {
  const h: Record<string, string> = {
    "content-type": "application/json",
    "CF-Connecting-IP": who.ip ?? "203.0.113.7",
    "User-Agent": who.ua ?? "TestBrowser/1.0",
    ...headers,
  };
  if (who.sid) h["cookie"] = `sid=${sidFor(who.sid)}`;
  return new Request(`https://demo.test${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
}

export async function submit(t: ReturnType<typeof makeApp>, over: Record<string, unknown> = {}, who: Who = {}) {
  const res = await t.call(request("POST", "/api/leads", { sid: "sid-a", ...who }, { ...lead(), turnstileToken: who.token ?? "ok", ...over }));
  return { status: res.status, body: (await res.json().catch(() => ({}))) as any, res };
}

export async function get(t: ReturnType<typeof makeApp>, path: string, who: Who = {}, headers: Record<string, string> = {}) {
  const res = await t.call(request("GET", path, { sid: "sid-a", ...who }, undefined, headers));
  return { status: res.status, body: (await res.json().catch(() => ({}))) as any, res };
}

export async function resetDb() {
  const db = (env as any).DB as D1Database;
  await db.batch([
    db.prepare("DELETE FROM leads WHERE seeded = 0"),
    db.prepare("DELETE FROM steps WHERE lead_id NOT IN (SELECT id FROM leads)"),
    db.prepare("DELETE FROM usage"),
    db.prepare("DELETE FROM visitors"),
    db.prepare("DELETE FROM model_events"),
  ]);
}

export const db = () => (env as any).DB as D1Database;
export async function count(sql: string, ...args: unknown[]) {
  const row = await db().prepare(sql).bind(...args).first<{ n: number }>();
  return row?.n ?? 0;
}
