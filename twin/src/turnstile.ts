// The bot check. Production: Cloudflare's siteverify with TURNSTILE_SECRET. Local development only: TURNSTILE_MODE=fake
// (passed with --var, never set in wrangler.jsonc) accepts the token "test-pass" and nothing else, and only on a localhost address.
import type { AppEnv } from "./env";

export const FAKE_PASS_TOKEN = "test-pass";
const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const isLocalHost = (host: string) => host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host.endsWith(".localhost");

export type VerifyTurnstile = (token: string, env: AppEnv, req: Request) => Promise<boolean>;

export const verifyTurnstile: VerifyTurnstile = async (token, env, req) => {
  if (!token) return false;
  if (env.TURNSTILE_MODE === "fake") {
    return isLocalHost(new URL(req.url).hostname) && token === FAKE_PASS_TOKEN;
  }
  if (!env.TURNSTILE_SECRET) {
    console.error(JSON.stringify({ level: "error", msg: "turnstile_secret_missing" }));
    return false; // fail closed
  }
  try {
    const body = new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token });
    const ip = req.headers.get("CF-Connecting-IP");
    if (ip) body.set("remoteip", ip); // sent to Cloudflare for the check only, never stored
    const res = await fetch(SITEVERIFY, { method: "POST", body, signal: AbortSignal.timeout(5000) });
    if (!res.ok) return false;
    return ((await res.json()) as { success?: boolean }).success === true;
  } catch (e) {
    console.error(JSON.stringify({ level: "error", msg: "turnstile_unreachable", error: e instanceof Error ? e.name : "error" }));
    return false;
  }
};
