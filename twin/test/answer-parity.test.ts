// The n8n pack reads the model's answer with its own copy of parseAnswer (pack/tools/code/lib_answer.js). Both must accept and refuse
// the same texts: this runs the shared cases in tests/fixtures/answer_cases.json through the twin; pack/tools/test_code.mjs runs the same file through the pack.
import { describe, expect, it } from "vitest";
import cases from "../../tests/fixtures/answer_cases.json";
import { parseAnswer } from "../src/core/answer";

describe("answer parity with the n8n pack (shared cases)", () => {
  it("has the shared cases", () => expect(cases.length).toBeGreaterThanOrEqual(30));
  for (const c of cases as Array<{ name: string; text: string; valid: boolean; expect?: unknown }>) {
    it(c.name, () => {
      const r = parseAnswer(c.text);
      expect(r.ok).toBe(c.valid);
      if (c.valid && r.ok) expect(r.value).toEqual(c.expect);
    });
  }
});
