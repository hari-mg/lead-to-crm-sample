// Which model the demo is really calling, in words a visitor can read. Built from the model's own id (the one the adapter reports,
// "<provider>:<model>"), so the page cannot drift from the deployed setting. Hari, 2026-12-17: the published scores are Claude's, the live
// demo may run another model, and the page must say which.
export interface ModelNote { name: string; host: string; free: boolean }

const HOSTS: Record<string, string> = {
  "workers-ai": "Cloudflare Workers AI",
  anthropic: "Anthropic",
  "openai-compatible": "an OpenAI-compatible service",
  fake: "a test stand-in",
};

export function describeModel(id: string): ModelNote {
  const at = id.indexOf(":");
  const provider = at < 0 ? "" : id.slice(0, at);
  const rest = at < 0 ? id : id.slice(at + 1);
  const name = rest.slice(rest.lastIndexOf("/") + 1);
  return { name, host: HOSTS[provider] ?? "", free: provider === "workers-ai" };
}
