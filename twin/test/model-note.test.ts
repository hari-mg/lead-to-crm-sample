import { describe, expect, it } from "vitest";
import { describeModel } from "../src/core/model-note";
import { get, makeApp } from "./helpers";

// Hari, 2026-12-17: the published scores come from Claude, the live demo runs a free Cloudflare model, so the page must say which model
// the visitor is using. The name comes from the model the Worker really calls, never from typed text.
describe("which model the demo runs", () => {
  it("[twin.model-note] a Workers AI model id becomes its short name, its host, and 'free'", () => {
    expect(describeModel("workers-ai:@cf/openai/gpt-oss-20b")).toEqual({ name: "gpt-oss-20b", host: "Cloudflare Workers AI", free: true });
    expect(describeModel("workers-ai:@cf/google/gemma-4-26b-a4b-it")).toEqual({ name: "gemma-4-26b-a4b-it", host: "Cloudflare Workers AI", free: true });
  });

  it("[twin.model-note] an Anthropic or other hosted model is named, with its host, and is not called free", () => {
    expect(describeModel("anthropic:claude-sonnet-5-5")).toEqual({ name: "claude-sonnet-5-5", host: "Anthropic", free: false });
    expect(describeModel("openai-compatible:some-model")).toEqual({ name: "some-model", host: "an OpenAI-compatible service", free: false });
  });

  it("[twin.model-note] an id nobody expected is still named, never left blank or throwing", () => {
    expect(describeModel("weird")).toEqual({ name: "weird", host: "", free: false });
    expect(describeModel("")).toEqual({ name: "", host: "", free: false });
  });

  it("[twin.model-note] GET /api/config carries the model the Worker calls", async () => {
    const t = makeApp();
    const { status, body } = await get(t, "/api/config");
    expect(status).toBe(200);
    expect(body.demo_model).toEqual({ name: "primary", host: "a test stand-in", free: false });
  });
});
