// A model call can be billed by the provider although it gave no usable answer. The cap must count those calls too, or a stream of
// failures could spend the shared free allowance unseen. Two paths: a reply with no text (usage carried on the BadOutput) and a call
// abandoned at the time limit (a worst-case estimate carried on the Timeout).
import { beforeEach, describe, expect, it } from "vitest";
import { createAnthropicModel } from "../src/adapters/anthropic";
import { estimateTokens } from "../src/adapters/http";
import { createOpenAiCompatibleModel } from "../src/adapters/openai-compatible";
import { createWorkersAiModel, readWorkersAiReply } from "../src/adapters/workers-ai";
import { neuronsFor } from "../src/core/neurons";
import { BadOutput, Timeout } from "../src/ports/model";
import { PRICES, db, get, makeApp, resetDb, submit } from "./helpers";

beforeEach(resetDb);

const usageRow = () => db().prepare("SELECT neurons, check_neurons, calls FROM usage WHERE day = '2026-12-14'").first<{ neurons: number; check_neurons: number; calls: number }>();
const REQ = { system: "SYSTEM TEXT", messages: [{ role: "user" as const, content: "lead text" }], maxOutputTokens: 300 };

describe("failed calls that were billed are charged to the cap", () => {
  it("[twin.charge-on-failure] a Workers AI reply with no text carries the usage the provider reported on its BadOutput", () => {
    let caught: unknown;
    try { readWorkersAiReply({ response: "", usage: { prompt_tokens: 800, completion_tokens: 100 } }, 5000, 1024); } catch (e) { caught = e; }
    expect(caught).toBeInstanceOf(BadOutput);
    expect((caught as BadOutput).message).toBe("Workers AI returned no text"); // the port's error class and message are unchanged
    expect((caught as BadOutput).usage).toEqual({ inputTokens: 800, outputTokens: 100 });
  });

  it("[twin.charge-on-failure] with no usage reported, a no-text reply is counted at the whole output limit (worst case)", () => {
    let caught: unknown;
    try { readWorkersAiReply({ response: null }, 3000, 1024); } catch (e) { caught = e; }
    expect((caught as BadOutput).usage).toEqual({ inputTokens: estimateTokens(" ".repeat(3000)), outputTokens: 1024 });
  });

  it("[twin.charge-on-failure] through the app: each no-text reply (2 calls) is charged, though the lead ends as Needs review", async () => {
    const ai = { run: async () => ({ response: "", usage: { prompt_tokens: 800, completion_tokens: 100 } }) };
    const t = makeApp({ primary: createWorkersAiModel(ai, "@cf/test") });
    const { status, body } = await submit(t);
    expect(status).toBe(201);
    expect(body.lead.status).toBe("needs_review");
    const u = (await usageRow())!;
    expect(u.neurons).toBeCloseTo(2 * 2.25, 2); // 800 in + 100 out at the dearest price in the table, twice
    expect(u.calls).toBe(2);
    const meter = await get(t, "/api/leads");
    expect(meter.body.budget.used).toBeCloseTo(4.5, 2);
  });

  it("[twin.charge-on-failure] the other adapters carry the provider's usage on a no-text reply too", async () => {
    const openai = createOpenAiCompatibleModel({
      baseUrl: "http://x.example/v1", model: "m",
      fetch: (async () => new Response(JSON.stringify({ choices: [{ message: { content: "" } }], usage: { prompt_tokens: 700, completion_tokens: 50 } }))) as unknown as typeof fetch,
    });
    const e1 = await openai.chat(REQ).catch((e) => e);
    expect(e1).toBeInstanceOf(BadOutput);
    expect(e1.usage).toEqual({ inputTokens: 700, outputTokens: 50 });
    const claude = createAnthropicModel({
      model: "m", apiKey: "k", baseUrl: "http://x.example/v1",
      fetch: (async () => new Response(JSON.stringify({ content: [], usage: { input_tokens: 650, output_tokens: 20 } }))) as unknown as typeof fetch,
    });
    const e2 = await claude.chat(REQ).catch((e) => e);
    expect(e2).toBeInstanceOf(BadOutput);
    expect(e2.usage).toEqual({ inputTokens: 650, outputTokens: 20 });
  });

  it("[twin.charge-on-failure] a call abandoned at the time limit carries a worst-case estimate: all the input and the whole output limit", async () => {
    const never = { run: () => new Promise<never>(() => {}) };
    const model = createWorkersAiModel(never, "@cf/test", 15);
    const e = await model.chat(REQ).catch((x) => x);
    expect(e).toBeInstanceOf(Timeout);
    expect(e.usage).toEqual({ inputTokens: estimateTokens(" ".repeat("SYSTEM TEXT".length + "lead text".length)), outputTokens: 300 });
  });

  it("[twin.charge-on-failure] through the app: every abandoned call (3 tries) is charged at the worst case, and the lead is saved as Needs review", async () => {
    let sentChars = 0;
    const never = { run: (_m: string, inputs: Record<string, any>) => { sentChars = inputs.messages.reduce((n: number, m: any) => n + m.content.length, 0); return new Promise<never>(() => {}); } };
    const t = makeApp({ primary: createWorkersAiModel(never, "@cf/test", 15) });
    const { status, body } = await submit(t);
    expect(status).toBe(201);
    expect(body.lead.status).toBe("needs_review");
    const worst = neuronsFor({ inputTokens: estimateTokens(" ".repeat(sentChars)), outputTokens: 1024 }, PRICES["fake:primary"]); // 1024 is the default output limit
    const u = (await usageRow())!;
    expect(u.neurons).toBeCloseTo(3 * worst, 1);
    expect(u.calls).toBe(3);
    expect(u.neurons).toBeGreaterThan(3 * 2.25); // dearer than a typical call: the cap errs on the safe side
  });

  it("[twin.charge-on-failure] a call that failed at once (network error, nothing billed) is NOT charged, and the lead's held Neurons are given back", async () => {
    const broken = { run: async () => { throw new Error("connection reset"); } };
    const t = makeApp({ primary: createWorkersAiModel(broken, "@cf/test") });
    const { body } = await submit(t);
    expect(body.lead.status).toBe("needs_review");
    const u = (await usageRow())!;
    expect(u.neurons).toBe(0);
    expect(u.calls).toBe(0);
  });
});
