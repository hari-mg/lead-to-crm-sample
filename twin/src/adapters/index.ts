// Chooses the adapters from the settings: CHAT_PROVIDER (workers-ai | openai-compatible | anthropic | fake), CHAT_MODEL, CHAT_STANDBY_MODEL.
// Keys are Worker secrets (CHAT_API_KEY), never in the repo.
import type { AppEnv } from "../env";
import type { ChatModel } from "../ports/model";
import { PRICES, type Prices } from "../prices";
import { createAnthropicModel } from "./anthropic";
import { FAKE_PRICE, createFakeModel } from "./fake";
import { createOpenAiCompatibleModel } from "./openai-compatible";
import { createWorkersAiModel } from "./workers-ai";
import { reasoningEffort } from "../core/config";

function make(env: AppEnv, model: string, primary: boolean): ChatModel {
  const effort = primary ? reasoningEffort(env) : undefined; // only the primary model; the standby may be a model that does not take it
  const timeoutMs = env.CHAT_TIMEOUT_MS && Number(env.CHAT_TIMEOUT_MS) > 0 ? Number(env.CHAT_TIMEOUT_MS) : undefined;
  switch (env.CHAT_PROVIDER) {
    case "workers-ai":
      if (!env.AI) throw new Error("CHAT_PROVIDER is workers-ai but the AI binding is missing");
      return createWorkersAiModel(env.AI, model, timeoutMs, effort);
    case "openai-compatible":
      if (!env.CHAT_BASE_URL) throw new Error("CHAT_PROVIDER is openai-compatible but CHAT_BASE_URL is not set");
      return createOpenAiCompatibleModel({ baseUrl: env.CHAT_BASE_URL, model, apiKey: env.CHAT_API_KEY, timeoutMs, reasoningEffort: effort });
    case "anthropic":
      if (!env.CHAT_API_KEY) throw new Error("CHAT_PROVIDER is anthropic but CHAT_API_KEY is not set");
      return createAnthropicModel({ model, apiKey: env.CHAT_API_KEY, baseUrl: env.CHAT_BASE_URL || undefined, timeoutMs });
    case "fake":
      return createFakeModel(model, { primary });
    default:
      throw new Error(`CHAT_PROVIDER "${env.CHAT_PROVIDER ?? ""}" is not one of workers-ai, openai-compatible, anthropic, fake`);
  }
}

/** The primary and the standby model for this request. With no standby set, the standby is the primary again (so a retired model ends as Needs review). */
export function createModels(env: AppEnv): { primary: ChatModel; standby: ChatModel } {
  const fake = env.CHAT_PROVIDER === "fake";
  const primaryName = env.CHAT_MODEL || (fake ? "fake:primary" : "");
  if (!primaryName) throw new Error("CHAT_MODEL is not set");
  const standbyName = env.CHAT_STANDBY_MODEL || (fake ? "fake:standby" : primaryName);
  return { primary: make(env, primaryName, true), standby: make(env, standbyName, false) };
}

/** The price table for this Worker: the real one, plus dev prices for the fake provider's two model names. */
export function pricesFor(env: AppEnv): Prices {
  if (env.CHAT_PROVIDER !== "fake") return PRICES;
  return { ...PRICES, [env.CHAT_MODEL || "fake:primary"]: FAKE_PRICE, [env.CHAT_STANDBY_MODEL || "fake:standby"]: FAKE_PRICE };
}
