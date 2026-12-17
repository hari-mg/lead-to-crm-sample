// Shared by the adapters: a request with a timeout, and the mapping of failures onto the port's typed errors.
import { BadOutput, ModelGone, QuotaExceeded, Timeout } from "../ports/model";

export const DEFAULT_TIMEOUT_MS = 25_000;
export type Fetch = typeof fetch;

/**
 * Races the work against a time limit. A call abandoned at the limit may still be running, and billed, at the provider, so the
 * Timeout carries `abandonedCost`, a worst-case token count (see worstCaseUsage), and the caller charges it to the cap.
 */
export async function withTimeout<T>(ms: number, work: Promise<T>, what: string, abandonedCost?: { inputTokens: number; outputTokens: number }): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const e = new Timeout(`${what} timed out after ${ms} ms`);
      if (abandonedCost) e.usage = abandonedCost;
      reject(e);
    }, ms);
  });
  try { return await Promise.race([work, timeout]); } finally { clearTimeout(timer ?? null); }
}

/** Rough token count when a provider returns no usage: about 4 characters a token (counted high on purpose so the cap errs safe). */
export const estimateTokens = (text: string) => Math.ceil(text.length / 3);

/** What an abandoned call can have cost at most: the whole input, and the output limit used up. */
export const worstCaseUsage = (sentChars: number, maxOutputTokens: number) => ({ inputTokens: estimateTokens(" ".repeat(sentChars)), outputTokens: maxOutputTokens });

export const toNumber = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);

/** Reads an error body without ever throwing. */
export async function errorText(res: Response): Promise<string> {
  try { return (await res.text()).slice(0, 300); } catch { return ""; }
}

/** An HTTP failure from an OpenAI-style or Anthropic-style endpoint, as a typed error. */
export function httpError(status: number, bodyText: string, provider: string): Error {
  const msg = `${provider} HTTP ${status}: ${bodyText}`;
  const lower = bodyText.toLowerCase();
  if (status === 410) return new ModelGone(msg);
  if (status === 404 && /model/.test(lower)) return new ModelGone(msg); // "model_not_found" and kin
  if (/insufficient_quota|exceeded your current quota|credit balance|daily free allocation/.test(lower)) return new QuotaExceeded(msg);
  if (status === 408 || status === 429 || status >= 500) return new Timeout(msg); // rate limits and server trouble are retried
  return new BadOutput(msg); // a 4xx that a retry will not cure (bad key, bad request): surfaces as Needs review with this text
}

export function networkError(e: unknown, provider: string): Error {
  if (e instanceof Timeout || e instanceof BadOutput) return e;
  const name = e instanceof Error ? e.name : "";
  return new Timeout(`${provider} network failure${name ? ` (${name})` : ""}`);
}
