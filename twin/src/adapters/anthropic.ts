// Adapter: Anthropic's native Messages API (the OpenAI-compatible layer is "not a long-term or production-ready solution", SPEC 6.4;
// reach it through the openai-compatible adapter to just try Claude). POST {baseUrl}/messages with x-api-key and anthropic-version.
// jsonSchema is accepted and not sent: the prompt asks for JSON and the caller validates. id = "anthropic:" + the model name.
import { BadOutput, type ChatModel, type ChatRequest, type ChatResult } from "../ports/model";
import { DEFAULT_TIMEOUT_MS, errorText, estimateTokens, httpError, networkError, toNumber, withTimeout, worstCaseUsage, type Fetch } from "./http";

export const ANTHROPIC_BASE_URL = "https://api.anthropic.com/v1";
export const ANTHROPIC_VERSION = "2023-06-01";
export interface AnthropicOptions { model: string; apiKey: string; baseUrl?: string; timeoutMs?: number; fetch?: Fetch }

export function createAnthropicModel(o: AnthropicOptions): ChatModel {
  const url = `${(o.baseUrl ?? ANTHROPIC_BASE_URL).replace(/\/+$/, "")}/messages`;
  const doFetch = o.fetch ?? fetch;
  return {
    id: `anthropic:${o.model}`,
    async chat(req: ChatRequest): Promise<ChatResult> {
      const started = Date.now();
      let res: Response;
      try {
        res = await withTimeout(o.timeoutMs ?? DEFAULT_TIMEOUT_MS, doFetch(url, {
          method: "POST",
          headers: { "content-type": "application/json", "x-api-key": o.apiKey, "anthropic-version": ANTHROPIC_VERSION },
          body: JSON.stringify({ model: o.model, system: req.system, messages: req.messages, max_tokens: req.maxOutputTokens, ...(req.temperature !== undefined ? { temperature: req.temperature } : {}) }),
        }), "Anthropic", worstCaseUsage(req.system.length + req.messages.reduce((n, m) => n + m.content.length, 0), req.maxOutputTokens));
      } catch (e) {
        throw networkError(e, "Anthropic");
      }
      if (!res.ok) throw httpError(res.status, await errorText(res), "Anthropic");
      let data: any;
      try { data = await res.json(); } catch { throw new BadOutput("Anthropic did not return JSON"); }
      const blocks: unknown[] = Array.isArray(data?.content) ? data.content : [];
      const text = blocks.map((b: any) => (b?.type === "text" && typeof b.text === "string" ? b.text : "")).join("");
      const sent = req.system.length + req.messages.reduce((n, m) => n + m.content.length, 0);
      if (text === "") { // billed all the same: carry the usage so the cap is charged
        const e = new BadOutput("Anthropic returned no text");
        e.usage = { inputTokens: toNumber(data?.usage?.input_tokens) ?? estimateTokens(" ".repeat(sent)), outputTokens: toNumber(data?.usage?.output_tokens) ?? req.maxOutputTokens };
        throw e;
      }
      return {
        text,
        usage: { inputTokens: toNumber(data?.usage?.input_tokens) ?? estimateTokens(" ".repeat(sent)), outputTokens: toNumber(data?.usage?.output_tokens) ?? estimateTokens(text) },
        latencyMs: Date.now() - started,
      };
    },
  };
}
