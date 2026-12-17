import { USD_PER_1000_NEURONS } from "../prices";

export interface TokenUsage { inputTokens: number; outputTokens: number }

/**
 * Neurons for one call, counted from its token usage and the price table (USD per million tokens).
 * Workers AI bills USD_PER_1000_NEURONS per 1,000 Neurons, so a Neuron is USD_PER_1000_NEURONS / 1000.
 * 800 in + 100 out at granite's price is 2.2545, kept to a hundredth (2.25): the meter, the cap and the SPEC's per-lead figures all use that.
 */
export function neuronsFor(usage: TokenUsage, price: { in: number; out: number }, usdPer1000Neurons = USD_PER_1000_NEURONS): number {
  const usd = (usage.inputTokens * price.in + usage.outputTokens * price.out) / 1_000_000;
  return Math.round((usd / (usdPer1000Neurons / 1000)) * 100) / 100;
}

/** A typical lead's tokens (about the system prompt plus a short message in, a short JSON object out); used only to estimate before a call. */
export const TYPICAL_LEAD_USAGE: TokenUsage = { inputTokens: 800, outputTokens: 100 };
