// Adapter: Cloudflare Workers AI through the AI binding. id = "workers-ai:" + the model id, for example "workers-ai:@cf/google/gemma-4-26b-a4b-it".
// Workers AI error codes (https://developers.cloudflare.com/workers-ai/platform/errors/, read 2026-12-13):
//   5028 (HTTP 410) model retired -> ModelGone; 5007 and 3042 (unknown or invalid model name) -> ModelGone;
//   3036 (HTTP 429, documented) and 4006 (seen through the binding on 2026-12-16, same wording) daily free allocation used -> QuotaExceeded; 3007, 3008 (HTTP 408) and 3040 (HTTP 429, capacity) -> Timeout, retried.
// The binding words the allowance error as "AiError: 4006: you have used up your daily free allocation of 10,000 neurons, ..." (read from the live twin's model_events row, 2026-12-16); the other codes are still [UNVERIFIED] through the binding. The mapping matches the code number or the message text.
// JSON mode is not used (SPEC 6.4): the prompt asks for JSON and the caller validates, so jsonSchema is accepted and not sent.
import { BadOutput, ModelGone, QuotaExceeded, Timeout, type ChatModel, type ChatRequest, type ChatResult } from "../ports/model";
import { DEFAULT_TIMEOUT_MS, estimateTokens, toNumber, withTimeout, worstCaseUsage } from "./http";

export interface AiBinding { run(model: string, inputs: Record<string, unknown>): Promise<unknown> }

export function mapWorkersAiError(e: unknown): Error {
  if (e instanceof ModelGone || e instanceof QuotaExceeded || e instanceof Timeout || e instanceof BadOutput) return e;
  const text = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
  if (/\b(5028|5007|3042)\b|\b410\b|deprecated|no longer available/i.test(text)) return new ModelGone(text.slice(0, 300));
  if (/\b(3036|4006)\b|daily free allocation|used up your daily/i.test(text)) return new QuotaExceeded(text.slice(0, 300));
  return new Timeout(text.slice(0, 300)); // 3007, 3008, 3040, 5xx, network: retried
}

/**
 * Workers AI chat models answer in one of two shapes: {response} (older) or OpenAI-style {choices:[{message:{content}}]} (newer).
 * A reply with no text was still billed (hidden reasoning can use the whole output limit), so the BadOutput carries its usage:
 * the reported figure, else an estimate with the output counted at maxOutputTokens (worst case) when that is known.
 */
export function readWorkersAiReply(r: unknown, sentChars: number, maxOutputTokens?: number): { text: string; inputTokens: number; outputTokens: number } {
  const o = (r ?? {}) as Record<string, any>;
  const inner = (o.result ?? o) as Record<string, any>;
  let text = inner.response ?? inner.choices?.[0]?.message?.content ?? inner.choices?.[0]?.text;
  if (text !== null && typeof text === "object") text = JSON.stringify(text);
  const u = inner.usage ?? {};
  const inputTokens = toNumber(u.prompt_tokens) ?? toNumber(u.input_tokens) ?? estimateTokens(" ".repeat(sentChars));
  if (typeof text !== "string" || text === "") {
    const e = new BadOutput("Workers AI returned no text");
    e.usage = { inputTokens, outputTokens: toNumber(u.completion_tokens) ?? toNumber(u.output_tokens) ?? maxOutputTokens ?? 0 };
    throw e;
  }
  return { text, inputTokens, outputTokens: toNumber(u.completion_tokens) ?? toNumber(u.output_tokens) ?? estimateTokens(text) };
}

/** reasoningEffort goes to the model as reasoning_effort (the chat-completions form; measured through Workers AI's REST address, not yet through the binding [UNVERIFIED until the first deploy]). */
export function createWorkersAiModel(ai: AiBinding, model: string, timeoutMs = DEFAULT_TIMEOUT_MS, reasoningEffort?: string): ChatModel {
  return {
    id: `workers-ai:${model}`,
    async chat(req: ChatRequest): Promise<ChatResult> {
      const messages = [{ role: "system", content: req.system }, ...req.messages];
      const started = Date.now();
      const sent = messages.reduce((n, m) => n + m.content.length, 0);
      let reply;
      try {
        reply = await withTimeout(timeoutMs, ai.run(model, { messages, max_tokens: req.maxOutputTokens, ...(req.temperature !== undefined ? { temperature: req.temperature } : {}), ...(reasoningEffort ? { reasoning_effort: reasoningEffort } : {}) }), "Workers AI", worstCaseUsage(sent, req.maxOutputTokens));
      } catch (e) {
        throw mapWorkersAiError(e);
      }
      const r = readWorkersAiReply(reply, sent, req.maxOutputTokens);
      return { text: r.text, usage: { inputTokens: r.inputTokens, outputTokens: r.outputTokens }, latencyMs: Date.now() - started };
    },
  };
}
