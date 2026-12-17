// The AI step (SPEC section 4, step 3): one model call, validated in code, with the retry rules.
//   network or 5xx (Timeout): up to 3 tries in all, with a short wait between.
//   an answer that is not valid (or BadOutput): 1 more try, 2 calls in all.
//   ModelGone (HTTP 410, error 5028): that request switches to the standby model and is flagged in model_events; a gone model is never retried.
//   QuotaExceeded: no retry; the caller plays the recorded run.
//   still failing: the lead is saved as Needs review, never made-up and never dropped.
import { ANSWER_SCHEMA, parseAnswer, type ScoreAnswer } from "./answer";
import { applyGuard } from "./guard";
import { neuronsFor, type TokenUsage } from "./neurons";
import { SYSTEM_PROMPT, userMessage, type LeadInput } from "./prompt";
import { BadOutput, ModelGone, QuotaExceeded, type ChatModel } from "../ports/model";
import type { Price, Prices } from "../prices";

export const MAX_NETWORK_TRIES = 3;
export const MAX_ANSWER_TRIES = 2;
export const RETRY_WAIT_MS = 500; // doubled after each failed try
export type EventKind = "success" | "gone" | "timeout" | "bad_output" | "quota" | "fallback";

export interface ScoreIO {
  models: { primary: ChatModel; standby: ChatModel };
  prices: Prices;
  maxOutputTokens: number;
  sleep(ms: number): Promise<void>;
  /** Called once per call that was billed, with the Neurons it cost: a returned call, a reply with no usable text, or a call abandoned at the time limit (a worst-case estimate). */
  charge(neurons: number): Promise<void>;
  event(model: string, kind: EventKind, detail: string): Promise<void>;
}

export type ScoreOutcome =
  | { kind: "scored"; answer: ScoreAnswer; modelId: string }
  | { kind: "needs_review"; why: string; modelId: string }
  | { kind: "quota" };

/** The price of a model; an id missing from the table is counted at the dearest known price, so the cap errs on the safe side. */
export function priceFor(prices: Prices, id: string): Price {
  const found = prices[id];
  if (found) return found;
  const all = Object.values(prices);
  return all.reduce((a, b) => (b.in + b.out > a.in + a.out ? b : a));
}

/** The token usage a failed call carries (BadOutput with a reply that had no text; Timeout for a call abandoned at the limit), if any. */
function billedUsage(e: unknown): TokenUsage | null {
  const u = (e as { usage?: Partial<TokenUsage> } | null)?.usage;
  const ok = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0;
  return u && ok(u.inputTokens) && ok(u.outputTokens) ? { inputTokens: u.inputTokens, outputTokens: u.outputTokens } : null;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);

export async function scoreLead(lead: LeadInput, io: ScoreIO): Promise<ScoreOutcome> {
  const { primary, standby } = io.models;
  const req = {
    system: SYSTEM_PROMPT,
    messages: [{ role: "user" as const, content: userMessage(lead) }],
    maxOutputTokens: io.maxOutputTokens,
    temperature: 0,
    jsonSchema: ANSWER_SCHEMA,
  };
  let model = primary;
  let switched = false;
  let networkTries = 0;
  let answerTries = 0;
  let lastWhy = "";

  for (;;) {
    let result;
    try {
      result = await model.chat(req);
    } catch (e) {
      const billed = billedUsage(e); // Cloudflare may have billed this call although it gave no usable answer
      if (billed) await io.charge(neuronsFor(billed, priceFor(io.prices, model.id)));
      if (e instanceof ModelGone) {
        await io.event(model.id, "gone", message(e));
        if (!switched && standby.id !== primary.id) {
          switched = true;
          await io.event(standby.id, "fallback", `switched from ${primary.id}`);
          model = standby;
          networkTries = 0;
          answerTries = 0;
          continue;
        }
        return { kind: "needs_review", why: `${model.id} is no longer available`, modelId: model.id };
      }
      if (e instanceof QuotaExceeded) {
        await io.event(model.id, "quota", message(e));
        return { kind: "quota" };
      }
      if (e instanceof BadOutput) {
        await io.event(model.id, "bad_output", message(e));
        lastWhy = `the model's answer was not usable (${message(e)})`;
        if (++answerTries >= MAX_ANSWER_TRIES) return { kind: "needs_review", why: lastWhy, modelId: model.id };
        continue;
      }
      // Timeout, or anything the adapter did not map: a network or server problem, retried.
      await io.event(model.id, "timeout", message(e));
      lastWhy = `the model did not answer (${message(e)})`;
      if (++networkTries >= MAX_NETWORK_TRIES) return { kind: "needs_review", why: lastWhy, modelId: model.id };
      await io.sleep(RETRY_WAIT_MS * 2 ** (networkTries - 1));
      continue;
    }

    await io.charge(neuronsFor(result.usage, priceFor(io.prices, model.id)));
    const parsed = parseAnswer(result.text);
    if (parsed.ok) {
      await io.event(model.id, "success", `${result.latencyMs} ms`);
      // The rule outside the model runs before the score is stored or routed: a lead that carries an instruction or looks like spam is never Hot.
      return { kind: "scored", answer: applyGuard(parsed.value, lead), modelId: model.id };
    }
    await io.event(model.id, "bad_output", parsed.error);
    lastWhy = `the answer was not valid (${parsed.error})`;
    if (++answerTries >= MAX_ANSWER_TRIES) return { kind: "needs_review", why: lastWhy, modelId: model.id };
  }
}
