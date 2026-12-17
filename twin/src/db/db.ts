// A thin D1 wrapper for one request. It counts the rows each write really wrote (D1's meta.rows_written, indexes included)
// so the twin can keep to its own per-day write ceiling on a shared account (SPEC 6.5, "Writes").
export const FLUSH_OVERHEAD_ROWS = 3; // the counter's own upsert, which cannot count itself

export class Db {
  /** Rows written by this request so far. */
  written = 0;
  /** Rows this request already added to the day's counter up front (the atomic reservation); flush adds only the difference. */
  reserved = 0;
  constructor(readonly d1: D1Database) {}

  prepare(sql: string, ...args: unknown[]): D1PreparedStatement {
    return this.d1.prepare(sql).bind(...args);
  }
  first<T = Record<string, unknown>>(sql: string, ...args: unknown[]): Promise<T | null> {
    return this.prepare(sql, ...args).first<T>();
  }
  async all<T = Record<string, unknown>>(sql: string, ...args: unknown[]): Promise<T[]> {
    return (await this.prepare(sql, ...args).all<T>()).results;
  }
  async run(sql: string, ...args: unknown[]): Promise<D1Result> {
    const r = await this.prepare(sql, ...args).run();
    this.written += r.meta?.rows_written ?? 1;
    return r;
  }
  /** One transaction: all statements apply or none. */
  async batch(stmts: D1PreparedStatement[]): Promise<D1Result[]> {
    if (stmts.length === 0) return [];
    const rs = await this.d1.batch(stmts);
    for (const r of rs) this.written += r.meta?.rows_written ?? 1;
    return rs;
  }
  /** Adds this request's rows to the day's counter (less what it reserved up front). Writes nothing when the request wrote nothing (reads never write). */
  async flush(day: string): Promise<void> {
    if (this.written <= 0 && this.reserved <= 0) return;
    const n = this.written + FLUSH_OVERHEAD_ROWS - this.reserved; // can be negative: the reservation was an estimate
    this.written = 0;
    this.reserved = 0;
    await this.d1
      .prepare("INSERT INTO usage (day, writes) VALUES (?, MAX(?, 0)) ON CONFLICT(day) DO UPDATE SET writes = MAX(writes + ?, 0)")
      .bind(day, n, n)
      .run();
  }
}
