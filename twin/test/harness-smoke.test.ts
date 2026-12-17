// Proves the test harness itself works (so the other suites fail only because the code is not built):
// migrations applied, bindings present, the prompt file importable. These pass now.
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import systemPrompt from "../../prompts/score.system.txt?raw";

describe("harness", () => {
  it("[harness] the five tables of SPEC 6.5 exist after the migrations", async () => {
    const rows = (await (env as any).DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'd1_%'").all()).results.map((r: any) => r.name);
    for (const t of ["leads", "steps", "usage", "visitors", "model_events"]) expect(rows).toContain(t);
  });
  it("[harness] one lead per visitor and email is enforced by the database", async () => {
    const db = (env as any).DB as D1Database;
    const ins = (id: string) => db.prepare("INSERT INTO leads (id,sid,name,email,email_key,message,status,day,created_at,updated_at) VALUES (?, 's', 'n', 'e', 'k', 'm', 'scored', 'd', 'c', 'u')").bind(id).run();
    await ins("one");
    await expect(ins("two")).rejects.toThrow();
    await db.prepare("DELETE FROM leads WHERE id = 'one'").run();
  });
  it("[harness] test bindings are present and the prompt file imports", () => {
    expect((env as any).VISITOR_DAILY_LIMIT).toBe("10");
    expect((env as any).CHAT_STANDBY_MODEL).toBe("fake:standby");
    expect(systemPrompt.length).toBeGreaterThan(500);
  });
});
