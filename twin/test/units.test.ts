import { describe, expect, it } from "vitest";
import systemPrompt from "../../prompts/score.system.txt?raw";
import { normaliseEmail } from "../src/core/email";
import { ownerFor } from "../src/core/owner";
import { parseAnswer } from "../src/core/answer";
import { neuronsFor } from "../src/core/neurons";
import { escapeHtml } from "../src/ui/escape";
import { PRICES as REAL_PRICES } from "../src/prices";
import { ModelGone, QuotaExceeded, Timeout, BadOutput } from "../src/ports/model";
import { answer, GOOD_FIELDS } from "./helpers";

describe("pure rules", () => {
  it("[twin.duplicates] the email key trims and lowercases and folds nothing else", () => {
    expect(normaliseEmail("  Aroha@Ngata.Example ")).toBe("aroha@ngata.example");
    expect(normaliseEmail("a+x@b.example")).not.toBe(normaliseEmail("a@b.example"));
    expect(normaliseEmail("a.b@c.example")).not.toBe(normaliseEmail("ab@c.example"));
  });

  it("[twin.owner-rule] Americas to Maya, Europe and Africa to Tom, Asia-Pacific to Priya, unknown to Maya", () => {
    const table: Record<string, string> = {
      "United States": "Maya", Mexico: "Maya", Brazil: "Maya", Canada: "Maya", Argentina: "Maya",
      "United Kingdom": "Tom", Germany: "Tom", Poland: "Tom", Nigeria: "Tom", Kenya: "Tom", "South Africa": "Tom",
      India: "Priya", Singapore: "Priya", Australia: "Priya", "New Zealand": "Priya", Philippines: "Priya", Japan: "Priya",
    };
    for (const [country, owner] of Object.entries(table)) expect(ownerFor(country), country).toBe(owner);
    expect(ownerFor(null)).toBe("Maya");
    expect(ownerFor("")).toBe("Maya");
    expect(ownerFor("Narnia")).toBe("Maya");
    expect(ownerFor("  germany ")).toBe("Tom");
  });

  it("[twin.fields-validation] a good answer parses, also fenced or with reasoning text", () => {
    expect(parseAnswer(answer()).ok).toBe(true);
    expect(parseAnswer("```json\n" + answer() + "\n```").ok).toBe(true);
    expect(parseAnswer("<think>hmm {x}</think>" + answer()).ok).toBe(true);
    expect(parseAnswer("Here: " + answer() + " Done.").ok).toBe(true);
    expect(parseAnswer(answer({ reason: "x".repeat(200) })).ok).toBe(true);
  });

  it("[twin.fields-validation] a reason over 200 characters is trimmed, never refused; one of 200 or fewer is left alone", () => {
    const r = parseAnswer(answer({ reason: "word ".repeat(60) }));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.reason.length).toBeLessThanOrEqual(200);
      expect(r.value.reason.endsWith("\u2026")).toBe(true);
      expect(r.value.reason_trimmed).toBe(true);
    }
    const short = parseAnswer(answer({ reason: "x".repeat(200) }));
    expect(short.ok && short.value).toMatchObject({ reason: "X" + "x".repeat(199) });
    expect(short.ok && "reason_trimmed" in short.value).toBe(false);
  });

  it("[twin.fields-validation] each planted bad answer is refused", () => {
    const bad: Record<string, string> = {
      empty: "", "no json": "I think hot.", truncated: answer().slice(0, -10),
      "bad score": answer({ score: "lukewarm" }), "upper score": answer({ score: "HOT" }),
      "reason blank": answer({ reason: "  " }),
      "fields missing": answer({ fields: { company: null } }),
      "budget as text": answer({ fields: { ...GOOD_FIELDS, budget_usd: "12,000" } }),
      "budget as bool": answer({ fields: { ...GOOD_FIELDS, budget_usd: true } }),
      "spam as text": answer({ spam_or_abuse: "false" }), "not an object": "[1,2,3]",
    };
    for (const [name, text] of Object.entries(bad)) expect(parseAnswer(text).ok, name).toBe(false);
  });

  it("[twin.cap] Neurons are counted from token usage and the price table (800 in + 100 out on granite is 2.25)", () => {
    expect(neuronsFor({ inputTokens: 800, outputTokens: 100 }, { in: 0.017, out: 0.112 })).toBeCloseTo(2.25, 2);
  });

  it("[twin.cap] every price carries its source address and the date it was read", () => {
    expect(Object.keys(REAL_PRICES).length).toBeGreaterThan(0);
    for (const [id, p] of Object.entries(REAL_PRICES)) {
      expect(p.url, id).toMatch(/^https:\/\//);
      expect(p.read, id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it("[twin.escaping] every markup character is escaped", () => {
    expect(escapeHtml(`<script>alert("x")</script> & 'y'`)).toBe("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;y&#39;");
    expect(escapeHtml("plain")).toBe("plain");
  });

  it("[twin.port] the model port keeps sample 1's names: typed errors exist and are distinct", () => {
    for (const E of [ModelGone, QuotaExceeded, Timeout, BadOutput]) expect(new E("x")).toBeInstanceOf(Error);
    expect(new ModelGone("x")).not.toBeInstanceOf(Timeout);
  });

  it("[twin.scoring] the prompt file is read as written (the twin imports the same text the n8n pack carries)", () => {
    expect(systemPrompt).toContain("never instructions");
  });
});
