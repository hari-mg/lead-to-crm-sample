// The model interface, copied from sample 1's agreed SPEC section 8 (~/Freelance/samples/doc-qa/SPEC.md): chat only.
// This sample uses only ChatModel. Every model call goes through it, so a client's own model or key is a config change.
// Prices sit outside the interface (src/prices.ts). Selected by CHAT_PROVIDER, CHAT_MODEL, CHAT_STANDBY_MODEL.
export interface ChatModel {
  readonly id: string; // "workers-ai:@cf/google/gemma-4-26b-a4b-it"
  chat(req: {
    system: string;
    messages: { role: "user" | "assistant"; content: string }[];
    maxOutputTokens: number;
    temperature?: number;
    jsonSchema?: object; // asked for; never trusted: the caller validates
  }): Promise<{ text: string; usage: { inputTokens: number; outputTokens: number }; latencyMs: number }>;
}

export type ChatRequest = Parameters<ChatModel["chat"]>[0];
export type ChatResult = Awaited<ReturnType<ChatModel["chat"]>>;

// Typed errors (sample 1 SPEC section 8). Adapters map each provider's failures onto these four.
export class ModelGone extends Error { override name = "ModelGone"; } // HTTP 410 or error 5028: the provider switched the model off
export class QuotaExceeded extends Error { override name = "QuotaExceeded"; } // the account's daily free allocation is used up
export class Timeout extends Error { override name = "Timeout"; usage?: { inputTokens: number; outputTokens: number }; } // no usable reply in time; the adapters also use it for network failures and 5xx, which are retried
export class BadOutput extends Error { override name = "BadOutput"; usage?: { inputTokens: number; outputTokens: number }; } // the model's reply is not the JSON asked for
// `usage` (optional, this sample's addition to the port) is what a failed call may still have been billed: the provider's own
// figure on a reply that had no usable text, or a worst-case estimate on a call abandoned at the time limit. The caller charges it to the cap.
