// Response helpers: every response carries the security headers; API answers are JSON, never HTML.
const CSP = [
  "default-src 'self'",
  "script-src 'self' https://challenges.cloudflare.com", // Turnstile's script
  "frame-src https://challenges.cloudflare.com", // Turnstile's widget
  "connect-src 'self' https://challenges.cloudflare.com",
  "img-src 'self' data:",
  "style-src 'self'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

export function secure(res: Response): Response {
  const h = new Headers(res.headers);
  h.set("x-content-type-options", "nosniff");
  h.set("content-security-policy", CSP);
  h.set("referrer-policy", "no-referrer");
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}

export function json(status: number, body: unknown, extra: Record<string, string> = {}, cookies: string[] = []): Response {
  // "<" is written as <: the same JSON, but never markup even if something sniffed it as HTML.
  const text = JSON.stringify(body).replace(/</g, "\\u003c");
  const h = new Headers({ "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extra });
  for (const c of cookies) h.append("set-cookie", c);
  return secure(new Response(text, { status, headers: h }));
}
