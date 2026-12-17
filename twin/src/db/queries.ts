import type { Db } from "./db";
import type { EventKind } from "../core/score";
import type { Step } from "../core/steps";
import { labelFor } from "../core/steps";

export interface LeadRow {
  id: string; sid: string | null; seeded: number; name: string; email: string; email_key: string; company: string; message: string;
  source: string; status: string; score: string | null; reason: string | null; owner: string | null; fields_json: string | null;
  model_id: string | null; hidden: number; day: string; created_at: string; updated_at: string;
}
export interface StepRow { seq: number; step: string; status: string; detail: string; at: string }

/** What the API returns for a lead: raw data (the page escapes on render), without the internal columns.
 *  The guard note (flags and the model's own score) is kept inside fields_json, so no migration is needed; it comes back as `guard`, not as a field. */
export function toApiLead(r: LeadRow) {
  const stored = r.fields_json ? (JSON.parse(r.fields_json) as Record<string, unknown>) : null;
  const { guard, ...fields } = stored ?? {};
  return {
    id: r.id, seeded: r.seeded === 1, name: r.name, email: r.email, company: r.company, message: r.message, source: r.source,
    status: r.status, score: r.score, label: labelFor(r.status, r.score), reason: r.reason, owner: r.owner,
    fields: stored ? fields : null, guard: (guard as { flags: string[]; model_score: string } | undefined) ?? null, model_id: r.model_id,
    created_at: r.created_at, updated_at: r.updated_at,
  };
}

// ---- day roll, usage, counters ----

/** The first request of a new UTC day deletes the old visitor rows (no cron). Seeded leads stay. */
export async function cleanup(db: Db, day: string, nowIso: string): Promise<void> {
  const weekAgo = new Date(Date.parse(nowIso) - 7 * 86_400_000).toISOString();
  const monthAgo = new Date(Date.parse(nowIso) - 30 * 86_400_000).toISOString().slice(0, 10);
  await db.batch([
    db.prepare("DELETE FROM steps WHERE lead_id IN (SELECT id FROM leads WHERE seeded = 0 AND day < ?)", day),
    db.prepare("DELETE FROM leads WHERE seeded = 0 AND day < ?", day),
    db.prepare("DELETE FROM visitors WHERE day < ?", day),
    db.prepare("DELETE FROM usage WHERE day < ?", monthAgo),
    db.prepare("DELETE FROM model_events WHERE at < ?", weekAgo),
  ]);
}

export interface UsageRow { neurons: number; check_neurons: number; calls: number; writes: number }
export async function getUsage(db: Db, day: string): Promise<UsageRow> {
  return (await db.first<UsageRow>("SELECT neurons, check_neurons, calls, writes FROM usage WHERE day = ?", day)) ?? { neurons: 0, check_neurons: 0, calls: 0, writes: 0 };
}
/** Visitors' calls count in `neurons` and `calls`; the daily check's calls count only in `check_neurons`. */
export async function addUsage(db: Db, day: string, bucket: "visitors" | "check", neurons: number, alreadyHeld = 0): Promise<void> {
  const v = bucket === "visitors";
  // `alreadyHeld` is the part of this charge that the lead's reservation already put in `neurons` (see reserve), so it is not added twice.
  await db.run(
    `INSERT INTO usage (day, neurons, check_neurons, calls) VALUES (?, ?, ?, ?)
     ON CONFLICT(day) DO UPDATE SET neurons = MAX(neurons + excluded.neurons, 0), check_neurons = check_neurons + excluded.check_neurons, calls = calls + excluded.calls`,
    day, v ? Math.max(neurons - alreadyHeld, 0) : 0, v ? 0 : neurons, v ? 1 : 0,
  );
}

/**
 * Atomic reservation before a lead's model call: holds `neurons` of the visitors' cap and `writes` of the day's write ceiling in ONE
 * conditional UPDATE, so parallel submits cannot all pass a read-then-act check. False when either would be exceeded (nothing is held).
 * The neurons are trued up as each call is charged (addUsage's alreadyHeld) and what is left is given back (releaseNeurons); the writes
 * are trued up when the request's rows are counted (Db.flush).
 */
export async function reserve(db: Db, day: string, neurons: number, writes: number, cap: number, ceiling: number): Promise<boolean> {
  const rs = await db.batch([
    db.prepare("INSERT OR IGNORE INTO usage (day) VALUES (?)", day),
    db.prepare("UPDATE usage SET neurons = neurons + ?, writes = writes + ? WHERE day = ? AND neurons + ? <= ? AND writes < ? RETURNING day", neurons, writes, day, neurons, cap, ceiling),
  ]);
  const ok = (rs[1]?.results?.length ?? 0) > 0;
  if (ok) db.reserved += writes;
  return ok;
}
export async function releaseNeurons(db: Db, day: string, neurons: number): Promise<void> {
  await db.run("UPDATE usage SET neurons = MAX(neurons - ?, 0) WHERE day = ?", neurons, day);
}

/** Leads accepted today (visitor slots taken and not given back): the meter's average is Neurons per lead, not per model call. */
export async function leadsToday(db: Db, day: string): Promise<number> {
  return (await db.first<{ n: number }>("SELECT COALESCE(SUM(count), 0) AS n FROM visitors WHERE day = ?", day))?.n ?? 0;
}

export async function recordEvent(db: Db, at: string, model: string, kind: EventKind, detail: string): Promise<void> {
  await db.run("INSERT INTO model_events (at, model, kind, detail) VALUES (?, ?, ?, ?)", at, model, kind, detail.slice(0, 300));
}

/** Counts one lead for this visitor today; false when they are already at the limit. Atomic in one statement. */
export async function takeVisitorSlot(db: Db, key: string, day: string, limit: number): Promise<boolean> {
  const r = await db.run(
    "INSERT INTO visitors (key, day, count) VALUES (?, ?, 1) ON CONFLICT(key, day) DO UPDATE SET count = count + 1 WHERE count < ? RETURNING count",
    key, day, limit,
  );
  return (r.results?.length ?? 0) > 0;
}
export async function giveBackVisitorSlot(db: Db, key: string, day: string): Promise<void> {
  await db.run("UPDATE visitors SET count = MAX(count - 1, 0) WHERE key = ? AND day = ?", key, day);
}

// ---- leads ----

export const findOwnLead = (db: Db, sid: string, emailKey: string) =>
  db.first<LeadRow>("SELECT * FROM leads WHERE sid = ? AND email_key = ? AND seeded = 0", sid, emailKey);

/** This visitor's own lead by id, whatever its day (the fallback when the day-filtered read finds nothing). */
export const getOwnLead = (db: Db, id: string, sid: string) =>
  db.first<LeadRow>("SELECT * FROM leads WHERE id = ? AND sid = ? AND seeded = 0 AND hidden = 0", id, sid);

export interface SaveLead {
  id: string; sid: string; name: string; email: string; emailKey: string; company: string; message: string; status: string;
  score: string | null; reason: string | null; owner: string | null; fieldsJson: string | null; modelId: string | null;
  day: string; at: string; steps: (Step & { at: string })[];
}

const stepInserts = (db: Db, leadId: string, steps: SaveLead["steps"]) =>
  steps.map((s, i) => db.prepare("INSERT INTO steps (lead_id, seq, step, status, detail, at) VALUES (?, ?, ?, ?, ?, ?)", leadId, i + 1, s.step, s.status, s.detail, s.at));

export async function insertLead(db: Db, l: SaveLead): Promise<void> {
  await db.batch([
    db.prepare(
      `INSERT INTO leads (id, sid, seeded, name, email, email_key, company, message, source, status, score, reason, owner, fields_json, model_id, hidden, day, created_at, updated_at)
       VALUES (?, ?, 0, ?, ?, ?, ?, ?, 'website form', ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
      l.id, l.sid, l.name, l.email, l.emailKey, l.company, l.message, l.status, l.score, l.reason, l.owner, l.fieldsJson, l.modelId, l.day, l.at, l.at,
    ),
    ...stepInserts(db, l.id, l.steps),
  ]);
}

/**
 * Same visitor, same email: the existing lead takes the new details and a fresh run of steps. Never touches a seeded lead.
 * It also takes today's day, so a lead that was saved across midnight (or any row still dated earlier) is visible again to its owner.
 */
export async function updateLead(db: Db, existingId: string, l: SaveLead): Promise<void> {
  await db.batch([
    db.prepare(
      `UPDATE leads SET name = ?, email = ?, company = ?, message = ?, status = ?, score = ?, reason = ?, owner = ?, fields_json = ?, model_id = ?, day = ?, updated_at = ?
       WHERE id = ? AND seeded = 0`,
      l.name, l.email, l.company, l.message, l.status, l.score, l.reason, l.owner, l.fieldsJson, l.modelId, l.day, l.at, existingId,
    ),
    db.prepare("DELETE FROM steps WHERE lead_id = ?", existingId),
    ...stepInserts(db, existingId, l.steps),
  ]);
}

export const isUniqueViolation = (e: unknown) => /UNIQUE constraint failed/i.test(e instanceof Error ? e.message : String(e));

/** Seeds plus this visitor's own leads from today; the daily check's lead (hidden) is never listed. Own leads first. */
export const listLeads = (db: Db, sid: string | null, day: string) =>
  db.all<LeadRow>(
    `SELECT * FROM leads WHERE hidden = 0 AND (seeded = 1 OR (sid = ? AND day = ?)) ORDER BY seeded ASC, created_at DESC, id`,
    sid ?? "", day,
  );

export const getVisibleLead = (db: Db, id: string, sid: string | null, day: string) =>
  db.first<LeadRow>("SELECT * FROM leads WHERE id = ? AND hidden = 0 AND (seeded = 1 OR (sid = ? AND day = ?))", id, sid ?? "", day);

export const getSteps = (db: Db, leadId: string) =>
  db.all<StepRow>("SELECT seq, step, status, detail, at FROM steps WHERE lead_id = ? ORDER BY seq", leadId);

// ---- health ----

const ERROR_KINDS = "('gone', 'timeout', 'bad_output', 'quota')";
export const lastError = (db: Db, since: string) =>
  db.first<{ id: number; at: string; model: string; kind: string; detail: string }>(
    `SELECT id, at, model, kind, detail FROM model_events WHERE kind IN ${ERROR_KINDS} AND at >= ? ORDER BY id DESC LIMIT 1`, since);
export const lastSuccess = (db: Db) =>
  db.first<{ id: number; at: string }>("SELECT id, at FROM model_events WHERE kind = 'success' ORDER BY id DESC LIMIT 1");
export async function fallbackInUse(db: Db, since: string, primaryId: string): Promise<boolean> {
  const f = await db.first<{ id: number }>("SELECT id FROM model_events WHERE kind = 'fallback' AND at >= ? ORDER BY id DESC LIMIT 1", since);
  if (!f) return false;
  const back = await db.first("SELECT 1 AS ok FROM model_events WHERE kind = 'success' AND model = ? AND id > ? LIMIT 1", primaryId, f.id);
  return back === null;
}
