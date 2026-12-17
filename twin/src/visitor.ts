// Who is calling: an anonymous session id (cookie) to show "your leads", and a daily visitor key for the per-visitor limit.
// The key is an HMAC of IP address + browser string + the UTC date, so it changes every day, and neither input is ever stored.
// Only ids this server minted are accepted: crypto.randomUUID() is a lowercase UUID v4. Anything else a client sends is replaced by a fresh id.
const SID_FORMAT = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function readSid(req: Request): string | null {
  const header = req.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === "sid") {
      const value = v.join("=");
      return SID_FORMAT.test(value) ? value : null;
    }
  }
  return null;
}

export function newSid(): string {
  return crypto.randomUUID();
}

export function sidCookie(sid: string, secure: boolean): string {
  return `sid=${sid}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400${secure ? "; Secure" : ""}`;
}

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

export async function visitorKey(req: Request, secret: string, day: string): Promise<string> {
  const ip = req.headers.get("CF-Connecting-IP") ?? "unknown";
  const ua = req.headers.get("User-Agent") ?? "";
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${ip}\n${ua}\n${day}`)));
}

/** Compares two secrets without leaking where they differ (both are hashed first, so lengths do not matter). */
export async function sameSecret(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [da, db] = await Promise.all([crypto.subtle.digest("SHA-256", enc.encode(a)), crypto.subtle.digest("SHA-256", enc.encode(b))]);
  const x = new Uint8Array(da), y = new Uint8Array(db);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i]! ^ y[i]!;
  return diff === 0;
}
