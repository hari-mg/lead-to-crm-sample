// The Worker's bindings and settings. Hand-written because the test runner declares its own Cloudflare.Env
// (test/env.d.ts) and the two must not collide; keep in step with wrangler.jsonc.
export interface AppEnv {
  DB: D1Database;
  AI?: Ai;
  // settings (wrangler.jsonc vars; all strings)
  CHAT_PROVIDER?: string; // workers-ai | openai-compatible | anthropic | fake
  CHAT_MODEL?: string;
  CHAT_STANDBY_MODEL?: string;
  CHAT_REASONING_EFFORT?: string; // low | medium | high | off: sent as reasoning_effort to the PRIMARY model (tested on gpt-oss-20b); blank or off sends nothing
  CHAT_BASE_URL?: string; // openai-compatible (required) and anthropic (optional) base address
  DEMO_CAP_NEURONS?: string;
  CHECK_RESERVE_NEURONS?: string;
  VISITOR_DAILY_LIMIT?: string;
  DAILY_WRITE_CEILING?: string; // rows this twin may write to D1 per UTC day (the account's 100,000 is shared with other apps)
  SCORE_MAX_OUTPUT_TOKENS?: string;
  CHAT_TIMEOUT_MS?: string;
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_MODE?: string; // "fake" only for local development; never set in wrangler.jsonc
  // secrets (wrangler secret put, or .dev.vars locally)
  CHAT_API_KEY?: string;
  TURNSTILE_SECRET?: string;
  VISITOR_KEY_SECRET?: string;
  CHECK_KEY?: string;
}
