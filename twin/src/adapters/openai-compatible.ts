// Adapter: any OpenAI-compatible chat endpoint (OpenAI, Azure OpenAI, Ollama, Workers AI's /ai/v1, Anthropic's compatibility layer).
// POST {baseUrl}/chat/completions with a Bearer key when one is set. No response_format by default (SPEC 6.4): the prompt asks for JSON
// and the caller validates, so jsonSchema is accepted and not sent. id = "openai-compatible:" + the model name.
import { BadOutput, type ChatModel, type ChatRequest, type ChatResult } from "../ports/model";
import { DEFAULT_TIMEOUT_MS, errorText, estimateTokens, httpError, networkError, toNumber, withTimeout, worstCaseUsage, type Fetch } from "./http";

export interface OpenAiCompatibleOptions { baseUrl: string; model: string; apiKey?: string; timeoutMs?: number; fetch?: Fetch; reasoningEffort?: string }

export function createOpenAiCompatibleModel(o: OpenAiCompatibleOptions): ChatModel {
  const url = `${o.baseUrl.replace(/\/+$/, "")}/chat/completions`;
  const doFetch = o.fetch ?? fetch;
  return {
    id: `openai-compatible:${o.model}`,
    async chat(req: ChatRequest): Promise<ChatResult> {
      const messages = [{ role: "system", content: req.system }, ...req.messages];
      const started = Date.now();
      let res: Response;
      try {
        res = await withTimeout(o.timeoutMs ?? DEFAULT_TIMEOUT_MS, doFetch(url, {
          method: "POST",
          headers: { "content-type": "application/json", ...(o.apiKey ? { authorization: `Bearer ${o.apiKey}` } : {}) },
          body: JSON.stringify({ model: o.model, messages, max_tokens: req.maxOutputTokens, ...(req.temperature !== undefined ? { temperature: req.temperature } : {}), ...(o.reasoningEffort ? { reasoning_effort: o.reasoningEffort } : {}) }),
        }), "OpenAI-compatible endpoint", worstCaseUsage(messages.reduce((n, m) => n + m.content.length, 0), req.maxOutputTokens));
      } catch (e) {
        throw networkError(e, "OpenAI-compatible endpoint");
      }
      if (!res.ok) throw httpError(res.status, await errorText(res), "OpenAI-compatible endpoint");
      let data: any;
      try { data = await res.json(); } catch { throw new BadOutput("the endpoint did not return JSON"); }
      const text = data?.choices?.[0]?.message?.content;
      const sent = messages.reduce((n, m) => n + m.content.length, 0);
      if (typeof text !== "string" || text === "") { // billed all the same: carry the usage so the cap is charged
        const e = new BadOutput("the endpoint returned no message text");
        e.usage = { inputTokens: toNumber(data?.usage?.prompt_tokens) ?? estimateTokens(" ".repeat(sent)), outputTokens: toNumber(data?.usage?.completion_tokens) ?? req.maxOutputTokens };
        throw e;
      }
      return {
        text,
        usage: {
          inputTokens: toNumber(data?.usage?.prompt_tokens) ?? estimateTokens(" ".repeat(sent)),
          outputTokens: toNumber(data?.usage?.completion_tokens) ?? estimateTokens(text),
        },
        latencyMs: Date.now() - started,
      };
    },
  };
}
