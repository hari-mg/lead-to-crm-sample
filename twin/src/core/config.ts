import type { AppEnv } from "../env";

// Defaults live in wrangler.jsonc vars. These fallbacks only apply when a var is missing or not a number, so logic never holds a number of its own.
export const FALLBACK_DEMO_CAP_NEURONS = 1500;
export const FALLBACK_CHECK_RESERVE_NEURONS = 30;
export const FALLBACK_VISITOR_DAILY_LIMIT = 10;
export const FALLBACK_SCORE_MAX_OUTPUT_TOKENS = 1024; // reasoning models spend hidden tokens inside this limit
export const FALLBACK_CHAT_REASONING_EFFORT = "low"; // gpt-oss-20b at the default "medium" ran out of the limit on 3 of 48 leads (valid JSON 0.938); at "low" 48 of 48 (screening, 2026-12-14)

export type ReasoningEffort = "low" | "medium" | "high";
/** The reasoning effort to send to the primary model: the var when it is low, medium or high; nothing when it is "off" or blank; the fallback when the var is missing. */
export function reasoningEffort(env: { CHAT_REASONING_EFFORT?: string }): ReasoningEffort | undefined {
  const v = env.CHAT_REASONING_EFFORT === undefined ? FALLBACK_CHAT_REASONING_EFFORT : env.CHAT_REASONING_EFFORT.trim().toLowerCase();
  return v === "low" || v === "medium" || v === "high" ? v : undefined;
}

function num(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return value !== undefined && value.trim() !== "" && Number.isFinite(n) && n >= 0 ? n : fallback;
}

export interface Settings {
  demoCap: number; // Neurons a day for this demo, visitors plus the check reserve
  checkReserve: number; // held back for the daily health check
  visitorCap: number; // what visitors can spend: demoCap - checkReserve
  visitorDailyLimit: number;
  maxOutputTokens: number;
}

export function settings(env: AppEnv): Settings {
  const demoCap = num(env.DEMO_CAP_NEURONS, FALLBACK_DEMO_CAP_NEURONS);
  const checkReserve = Math.min(num(env.CHECK_RESERVE_NEURONS, FALLBACK_CHECK_RESERVE_NEURONS), demoCap);
  return {
    demoCap, checkReserve, visitorCap: demoCap - checkReserve,
    visitorDailyLimit: Math.floor(num(env.VISITOR_DAILY_LIMIT, FALLBACK_VISITOR_DAILY_LIMIT)),
    maxOutputTokens: Math.floor(num(env.SCORE_MAX_OUTPUT_TOKENS, FALLBACK_SCORE_MAX_OUTPUT_TOKENS)) || FALLBACK_SCORE_MAX_OUTPUT_TOKENS,
  };
}

export const utcDay = (d: Date): string => d.toISOString().slice(0, 10);
export const iso = (d: Date): string => d.toISOString();
/** Next 00:00 UTC, as "2026-12-15T00:00:00Z". */
export function nextReset(d: Date): string {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1));
  return t.toISOString().replace(".000Z", "Z");
}
