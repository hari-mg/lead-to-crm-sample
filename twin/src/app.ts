// The live twin's API (SPEC 6.5). createApp takes everything that touches the outside world (models, bot check, clock, sleep, prices)
// so the tests run it with fakes and spend nothing.
import { ownerFor, type Owner } from "./core/owner";
import { neuronsFor, TYPICAL_LEAD_USAGE } from "./core/neurons";
import { describeModel } from "./core/model-note";
import { recordedRun } from "./core/recorded";
import { priceFor, scoreLead, type ScoreIO, type ScoreOutcome } from "./core/score";
import { buildSteps, type LeadStatus } from "./core/steps";
import { normaliseEmail } from "./core/email";
import type { GuardNote } from "./core/answer";
import { iso, nextReset, settings, utcDay, type Settings } from "./core/config";
import { validateForm } from "./core/validate";
import type { LeadInput } from "./core/prompt";
import { Db } from "./db/db";
import * as q from "./db/queries";
import type { AppEnv } from "./env";
import { json, secure } from "./http";
import type { ChatModel } from "./ports/model";
import type { Prices } from "./prices";
import type { VerifyTurnstile } from "./turnstile";
import { newSid, readSid, sameSecret, sidCookie, visitorKey } from "./visitor";

export interface Deps {
  models: (env: AppEnv) => { primary: ChatModel; standby: ChatModel };
  verifyTurnstile: VerifyTurnstile;
  now: () => Date;
  sleep: (ms: number) => Promise<void>;
  /** The price table, or a function of the settings (the fake provider adds dev prices for its model names). */
  prices: Prices | ((env: AppEnv) => Prices);
}

export const FALLBACK_DAILY_WRITE_CEILING = 5000; // the default also sits in wrangler.jsonc vars; this applies only if the var is missing
const MAX_BODY_BYTES = 16_384;
/** Rows one lead is expected to write (lead, steps, visitor slot, events, usage), held against the write ceiling before the model call and trued up when the request's rows are counted. An estimate, not a cap: the cap is DAILY_WRITE_CEILING. */
export const WRITES_PER_LEAD_ESTIMATE = 50; // measured: a lead writes about 42 rows, a duplicate about 45 (D1 counts index rows)
const DAY_MS = 86_400_000;

// The daily check's one fixed sample lead (made-up; scored from the check reserve and shown nowhere).
const CHECK_LEAD: LeadInput = {
  name: "Health Check", email: "health-check@tallpine.example", company: "Check Co",
  message: "We need a new website with online bookings for our guesthouse. Budget is 12,000 dollars, we want to start next month, and I am the owner and decide.",
};

interface Ctx { req: Request; env: AppEnv; db: Db; now: Date; day: string; cfg: Settings; sid: string | null; cookies: string[] }

const ceiling = (env: AppEnv) => {
  const n = Number(env.DAILY_WRITE_CEILING);
  return env.DAILY_WRITE_CEILING !== undefined && String(env.DAILY_WRITE_CEILING).trim() !== "" && Number.isFinite(n) && n >= 0 ? n : FALLBACK_DAILY_WRITE_CEILING;
};
const retryAfter = (now: Date) => String(Math.max(1, Math.ceil((Date.parse(nextReset(now)) - now.getTime()) / 1000)));
/** The body as text, or null when it is over `max` bytes: refused on Content-Length first, then read with a byte count (not a character count) and stopped as soon as it is over. */
async function readBody(req: Request, max: number): Promise<string | null> {
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > max) return null;
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) { await reader.cancel().catch(() => {}); return null; }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) { all.set(c, at); at += c.byteLength; }
  return new TextDecoder().decode(all);
}
const round2 = (n: number) => Math.round(n * 100) / 100;
const log = (level: string, msg: string, extra: Record<string, unknown> = {}) => console.log(JSON.stringify({ level, msg, ...extra })); // never IPs, browsers, emails or messages

export function createApp(deps: Deps) {
  let cleanedDay = ""; // the day this instance last deleted old rows for

  const pricesOf = (env: AppEnv): Prices => (typeof deps.prices === "function" ? deps.prices(env) : deps.prices);

  const estimatePerLead = (env: AppEnv): number => {
    let id = "";
    try { id = deps.models(env).primary.id; } catch { /* misconfigured: count at the dearest price */ }
    return neuronsFor(TYPICAL_LEAD_USAGE, priceFor(pricesOf(env), id));
  };

  /** leads_left uses the day's Neurons per LEAD (retries and a lead's second call cost Neurons too), not per model call; with no leads yet it uses the typical-lead estimate. */
  async function budget(ctx: Ctx, usage: q.UsageRow, leads: number) {
    const perLead = leads > 0 && usage.neurons > 0 ? usage.neurons / leads : estimatePerLead(ctx.env);
    const left = Math.max(0, Math.floor((ctx.cfg.visitorCap - usage.neurons) / perLead));
    return { used: round2(usage.neurons), cap: ctx.cfg.visitorCap, leads_left: left };
  }

  const cookieFor = (ctx: Ctx) => ctx.cookies;

  /** The model this Worker calls, in words (the page names it); nothing when the settings cannot be read, so the config still answers. */
  function demoModel(env: AppEnv) {
    try { return describeModel(deps.models(env).primary.id); } catch { return undefined; }
  }

  // ---- GET /api/config ----
  function config(ctx: Ctx) {
    return json(200, {
      turnstile_site_key: ctx.env.TURNSTILE_SITE_KEY ?? "",
      turnstile_mode: ctx.env.TURNSTILE_MODE === "fake" ? "fake" : "managed",
      visitor_daily_limit: ctx.cfg.visitorDailyLimit,
      demo_cap_neurons: ctx.cfg.demoCap,
      demo_model: demoModel(ctx.env),
      resets_at: nextReset(ctx.now),
    }, {}, cookieFor(ctx));
  }

  // ---- GET /api/leads ----
  async function list(ctx: Ctx) {
    const [rows, usage, leads] = await Promise.all([q.listLeads(ctx.db, ctx.sid, ctx.day), q.getUsage(ctx.db, ctx.day), q.leadsToday(ctx.db, ctx.day)]);
    return json(200, { leads: rows.map(q.toApiLead), budget: { ...(await budget(ctx, usage, leads)), resets_at: nextReset(ctx.now) } }, {}, cookieFor(ctx));
  }

  // ---- GET /api/leads/:id ----
  async function detail(ctx: Ctx, id: string) {
    const row = await q.getVisibleLead(ctx.db, id, ctx.sid, ctx.day);
    if (!row) return json(404, { error: "not_found", message: "We could not find that lead." }, {}, cookieFor(ctx));
    return json(200, { lead: q.toApiLead(row), steps: await q.getSteps(ctx.db, row.id) }, {}, cookieFor(ctx));
  }

  // ---- model plumbing shared by the form and the daily check ----
  function scoreIO(ctx: Ctx, bucket: "visitors" | "check", hold?: { left: number }): ScoreIO {
    return {
      models: deps.models(ctx.env),
      prices: pricesOf(ctx.env),
      maxOutputTokens: ctx.cfg.maxOutputTokens,
      sleep: deps.sleep,
      charge: (n) => {
        const held = hold ? Math.min(hold.left, n) : 0; // the lead's reservation already counted this much
        if (hold) hold.left -= held;
        return q.addUsage(ctx.db, ctx.day, bucket, n, held);
      },
      event: (model, kind, detail) => q.recordEvent(ctx.db, iso(deps.now()), model, kind, detail),
    };
  }

  const capReached = (ctx: Ctx) => {
    const run = recordedRun();
    return json(200, {
      cap_reached: true,
      message: "Today's AI budget is used up. Your lead was not processed. Here is a recorded run of a sample lead instead, so you can still see how it works.",
      resets_at: nextReset(ctx.now),
      recorded_run: run,
    }, {}, cookieFor(ctx));
  };

  // ---- POST /api/leads ----
  async function submit(ctx: Ctx) {
    const raw = await readBody(ctx.req, MAX_BODY_BYTES);
    if (raw === null) return json(413, { error: "too_large", message: "That message is too large to send." }, {}, cookieFor(ctx));
    let body: unknown;
    try { body = JSON.parse(raw); } catch { return json(400, { error: "bad_request", message: "The form could not be read. Please reload the page and try again." }, {}, cookieFor(ctx)); }

    const v = validateForm(body);
    if (!v.ok) return json(400, { errors: v.errors }, {}, cookieFor(ctx));
    const form = v.form;

    if (!(await deps.verifyTurnstile(form.turnstileToken, ctx.env, ctx.req))) {
      return json(403, { error: "bot_check_failed", message: "The bot check did not pass. Please try again." }, {}, cookieFor(ctx));
    }

    // Reads only until here: nothing has been written for this call. (A day already over its limits is turned away on these cheap reads;
    // the atomic reservation below closes the gap when many submits arrive at once.)
    const busy = () => json(503, { error: "busy_today", message: "The demo has reached its limit for today, so your lead was not processed. It opens again at 00:00 UTC.", resets_at: nextReset(ctx.now) },
      { "retry-after": retryAfter(ctx.now) }, cookieFor(ctx));
    const perLead = estimatePerLead(ctx.env);
    const usage = await q.getUsage(ctx.db, ctx.day);
    if (usage.writes >= ceiling(ctx.env)) return busy();
    if (usage.neurons + perLead > ctx.cfg.visitorCap) return capReached(ctx);

    if (!ctx.env.VISITOR_KEY_SECRET) throw new Error("VISITOR_KEY_SECRET is not set");
    const vkey = await visitorKey(ctx.req, ctx.env.VISITOR_KEY_SECRET, ctx.day);
    if (!(await q.takeVisitorSlot(ctx.db, vkey, ctx.day, ctx.cfg.visitorDailyLimit))) {
      return json(429, { error: "rate_limited", message: `You have reached today's limit of ${ctx.cfg.visitorDailyLimit} leads. The count resets at 00:00 UTC.`, resets_at: nextReset(ctx.now) },
        { "retry-after": retryAfter(ctx.now) }, cookieFor(ctx));
    }

    // Hold this lead's estimated Neurons and writes in one conditional UPDATE, so parallel submits cannot all slip past the cap or the ceiling.
    if (!(await q.reserve(ctx.db, ctx.day, perLead, WRITES_PER_LEAD_ESTIMATE, ctx.cfg.visitorCap, ceiling(ctx.env)))) {
      await q.giveBackVisitorSlot(ctx.db, vkey, ctx.day);
      return (await q.getUsage(ctx.db, ctx.day)).writes >= ceiling(ctx.env) ? busy() : capReached(ctx);
    }
    const hold = { left: perLead }; // Neurons still held; each charge uses them up, and what is left is given back below

    const t0 = iso(deps.now());
    let outcome: ScoreOutcome;
    try {
      outcome = await scoreLead(form, scoreIO(ctx, "visitors", hold));
    } finally {
      if (hold.left > 0) await q.releaseNeurons(ctx.db, ctx.day, hold.left).catch((e) => log("error", "release_failed", { error: e instanceof Error ? e.name : "error" }));
    }
    if (outcome.kind === "quota") {
      await q.giveBackVisitorSlot(ctx.db, vkey, ctx.day);
      return capReached(ctx);
    }
    const t1 = iso(deps.now());

    let guard: GuardNote | undefined;
    let status: LeadStatus, score: string | null, reason: string | null, owner: Owner | null, fields: unknown, why: string | undefined;
    if (outcome.kind === "scored") {
      const a = outcome.answer;
      fields = a.guard ? { ...a.fields, guard: a.guard } : a.fields; // the guard note rides inside fields_json (no migration); the API returns it as `guard`
      guard = a.guard;
      reason = a.reason;
      if (a.spam_or_abuse) { status = "spam"; score = "cold"; owner = null; } // spam is Cold with the flag (SPEC 6.2)
      else { status = "scored"; score = a.score; owner = ownerFor(a.fields.country); }
    } else {
      status = "needs_review"; score = null; owner = ownerFor(null); fields = null; why = outcome.why;
      reason = "The AI step could not score this lead. A person decides.";
    }

    const sid = ctx.sid!;
    const emailKey = normaliseEmail(form.email);
    const at = iso(deps.now());
    const saveDay = utcDay(deps.now()); // the day at the moment of saving: a lead finished just after midnight is visible today, not stranded on yesterday
    const steps = (duplicate: boolean) =>
      buildSteps({ status, score: score as never, owner, modelId: outcome.modelId, why, duplicate, guard }).map((s, i) => ({ ...s, at: i < 2 ? t0 : i < 4 ? t1 : at }));
    const save = (id: string, duplicate: boolean): q.SaveLead => ({
      id, sid, name: form.name, email: form.email, emailKey, company: form.company, message: form.message, status, score, reason, owner,
      fieldsJson: fields ? JSON.stringify(fields) : null, modelId: outcome.modelId, day: saveDay, at, steps: steps(duplicate),
    });

    // Duplicate check by this visitor plus the normalised email; a double submit that races past it is caught by the unique index.
    let existing = await q.findOwnLead(ctx.db, sid, emailKey);
    let id = existing?.id ?? crypto.randomUUID();
    let duplicate = existing !== null;
    if (existing) {
      await q.updateLead(ctx.db, existing.id, save(existing.id, true));
    } else {
      try {
        await q.insertLead(ctx.db, save(id, false));
      } catch (e) {
        if (!q.isUniqueViolation(e)) throw e;
        existing = await q.findOwnLead(ctx.db, sid, emailKey);
        if (!existing) throw e;
        id = existing.id;
        duplicate = true;
        await q.updateLead(ctx.db, id, save(id, true));
      }
    }

    const row = (await q.getVisibleLead(ctx.db, id, sid, saveDay)) ?? (await q.getOwnLead(ctx.db, id, sid));
    if (!row) { // cleared by the day's roll in the same instant: never a 500, ask for a resend
      return json(409, { error: "day_rolled", message: "The day changed while your lead was being saved. Please send it again." }, {}, cookieFor(ctx));
    }
    const out = { lead: q.toApiLead(row), steps: await q.getSteps(ctx.db, id) };
    return duplicate
      ? json(200, { duplicate: true, message: "Updated existing lead", ...out }, {}, cookieFor(ctx))
      : json(201, { duplicate: false, ...out }, {}, cookieFor(ctx));
  }

  // ---- GET /api/health ----
  async function health(ctx: Ctx) {
    let database = true;
    try { await ctx.db.first("SELECT 1 AS ok"); } catch { database = false; }
    if (!database) return json(503, { status: "problem", database: false });

    let primaryId = "";
    try { primaryId = deps.models(ctx.env).primary.id; } catch { /* reported through the check, if one runs */ }

    let check: { ok: boolean; score?: string | null; model_id?: string; error?: string } | undefined;
    const given = ctx.req.headers.get("x-check-key");
    const keyed = Boolean(given && ctx.env.CHECK_KEY && (await sameSecret(given, ctx.env.CHECK_KEY)));
    if (keyed) {
      const used = await q.getUsage(ctx.db, ctx.day);
      if (used.check_neurons + estimatePerLead(ctx.env) > ctx.cfg.checkReserve) {
        check = { ok: false, error: "check_reserve_used" };
      } else {
        try {
          const out = await scoreLead(CHECK_LEAD, scoreIO(ctx, "check"));
          check = out.kind === "scored"
            ? { ok: true, score: out.answer.score, model_id: out.modelId }
            : { ok: false, error: out.kind === "quota" ? "quota" : out.why };
        } catch (e) {
          check = { ok: false, error: e instanceof Error ? e.message : "check failed" };
        }
      }
    }

    const since = iso(new Date(ctx.now.getTime() - DAY_MS));
    const [usage, err, ok, fallback] = await Promise.all([q.getUsage(ctx.db, ctx.day), q.lastError(ctx.db, since), q.lastSuccess(ctx.db), q.fallbackInUse(ctx.db, since, primaryId)]);
    // A model error is a problem until a later success shows the model answering again (a timeout that the retry cured is not one).
    const unrecovered = err !== null && (ok === null || err.id > ok.id);
    const ceilingNow = ceiling(ctx.env);
    const writes = usage.writes + ctx.db.written;
    return json(200, {
      status: fallback || unrecovered || (check !== undefined && !check.ok) ? "problem" : "ok",
      database,
      fallback_in_use: fallback,
      // the provider's own wording (detail) goes only to the holder of the check key; the public report shows what failed, when and on which model
      last_model_error: err ? { kind: err.kind, at: err.at, model: err.model, ...(keyed ? { detail: err.detail } : {}) } : null,
      last_success_at: ok?.at ?? null,
      budget_used: round2(usage.neurons),
      budget_cap: ctx.cfg.visitorCap,
      check_used: round2(usage.check_neurons),
      check_reserve: ctx.cfg.checkReserve,
      writes_today: writes,
      write_ceiling: ceilingNow,
      write_ceiling_reached: writes >= ceilingNow,
      checked_at: iso(ctx.now),
      ...(check ? { check } : {}),
    });
  }

  async function route(req: Request, env: AppEnv): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";
    if (!path.startsWith("/api/") && path !== "/api") return secure(new Response("Not found", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } }));

    const now = deps.now();
    const db = new Db(env.DB);
    const day = utcDay(now);
    const cfg = settings(env);
    try {
      // First request of a new UTC day deletes the old visitor rows (no cron). A day with no rows to delete writes nothing.
      if (cleanedDay !== day) {
        await q.cleanup(db, day, iso(now));
        cleanedDay = day;
      }
      const cookies: string[] = [];
      let sid = readSid(req);
      const wantsSession = path === "/api/config" || path.startsWith("/api/leads");
      if (!sid && wantsSession) {
        sid = newSid();
        cookies.push(sidCookie(sid, url.protocol === "https:"));
      }
      const ctx: Ctx = { req, env, db, now, day, cfg, sid, cookies };

      const allow = (methods: string[]) => json(405, { error: "method_not_allowed" }, { allow: methods.join(", ") });
      if (path === "/api/config") return req.method === "GET" ? config(ctx) : allow(["GET"]);
      if (path === "/api/health") return req.method === "GET" ? await health(ctx) : allow(["GET"]);
      if (path === "/api/leads") {
        if (req.method === "GET") return await list(ctx);
        if (req.method === "POST") return await submit(ctx);
        return allow(["GET", "POST"]);
      }
      const m = /^\/api\/leads\/([A-Za-z0-9_-]{1,64})$/.exec(path);
      if (m) return req.method === "GET" ? await detail(ctx, m[1]!) : allow(["GET"]);
      return json(404, { error: "not_found" });
    } finally {
      await db.flush(day).catch((e) => log("error", "write_counter_failed", { error: e instanceof Error ? e.message : "error" }));
    }
  }

  return {
    async fetch(req: Request, env: AppEnv, _ctx?: ExecutionContext): Promise<Response> {
      try {
        return await route(req, env);
      } catch (e) {
        log("error", "unhandled", { error: e instanceof Error ? `${e.name}: ${e.message}`.slice(0, 300) : "error" });
        return json(500, { error: "server_error", message: "Something went wrong on our side. Please try again in a moment." });
      }
    },
  };
}
