// The price table, outside the model interface (sample 1 SPEC section 8). One file: config/prices.json is the single source;
// each entry carries the page it was read from (url) and the date it was read (read).
import raw from "../../config/prices.json";

export interface Price { in: number; out: number; read: string; url: string } // USD per million tokens
export type Prices = Record<string, Price>;

export const PRICES: Prices = raw.models as Prices;
/** What Cloudflare bills per 1,000 Neurons, USD (pricing page, read 2026-12-12 per config/prices.json). */
export const USD_PER_1000_NEURONS: number = raw.usd_per_1000_neurons;
