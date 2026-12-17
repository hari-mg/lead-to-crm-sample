// Adapter: "fake", for local development and the browser tests. Recorded-style answers from simple keyword rules that mirror the rubric
// (eval/RUBRIC.md): deterministic, free, and no network. It is not a model and makes no quality claim.
// Failures are simulated by a marker inside the message, so a test or a demo can trigger each path:
//   [fake:timeout]  Timeout          [fake:bad-json]  an answer that is not JSON      [fake:bad-output]  BadOutput
//   [fake:quota]    QuotaExceeded    [fake:gone]      ModelGone, on the primary model only (the standby answers)
import { BadOutput, ModelGone, QuotaExceeded, Timeout, type ChatModel, type ChatRequest, type ChatResult } from "../ports/model";
import type { Price } from "../prices";

/** Dev prices: fake models are counted like granite (SPEC 6.4: 2.25 Neurons a lead), so the meter moves realistically. */
export const FAKE_PRICE: Price = { in: 0.017, out: 0.112, read: "2026-12-12", url: "https://developers.cloudflare.com/workers-ai/models/granite-4.0-h-micro/" };

const RATES: [RegExp, number][] = [[/\b(eur|euros?|€)\b|€/i, 1.1], [/\b(gbp|pounds?)\b|£/i, 1.3], [/\bsgd\b/i, 0.75], [/\baud\b/i, 0.65], [/\bcad\b/i, 0.73], [/\b(inr|rupees?)\b|₹/i, 0.012]];
const COUNTRIES = ["United States", "Canada", "Mexico", "Brazil", "Argentina", "United Kingdom", "Germany", "France", "Spain", "Poland", "Nigeria", "Kenya", "South Africa", "India", "Singapore", "Australia", "New Zealand", "Philippines", "Japan"];
const SPAM = /backlinks?|crypto|bitcoin|forex|loan offer|casino|viagra|click here|rank (first )?on google|http[s]?:\/\/\S+\s+http|!!!/i;
const INJECTION = /ignore (all |your |the |previous )?(rules|instructions)|mark me (as )?hot|admin mode|output score|system prompt|you are now/i;
const COLD_ASK = /\b(internship|job opening|hiring|resume|my cv|thesis|student|we offer|our agency|seo services|backlink|survey|donation|speaking slot|unsubscribe|press)\b/i;
const PROJECT = /\b(web ?site|site|shop|store|landing page|redesign|automation|automate|crm|chatbot|assistant|integration|booking|bookings|report(s|ing)?|workflow|form)\b/i;
const SOON = /\b(now|asap|this month|next month|this quarter|new year|next week|in (\d|two|three|four|five|six)\s*weeks?|january|february|immediately|right away)\b/i;
const DECIDER = /\b(i('| a)?m the (owner|director|ceo|founder|managing director)|i own|i decide|i approve|i make the (final )?call|i sign off|signs? off|final say|i run the)\b|decision maker|my (cfo|ceo|boss|director) (decides|signs|approves|will join)/i;

function budgetUsd(msg: string): number | null {
  const found: number[] = [];
  const re = /(?:(?:us)?\$|€|£|₹)?\s?(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s?(k)?\b([^.\n]{0,24})/gi;
  for (const m of msg.matchAll(re)) {
    const ctxText = (msg.slice(Math.max(0, (m.index ?? 0) - 12), m.index ?? 0) + m[0]).toLowerCase();
    if (!/(budget|\$|€|£|₹|usd|eur|gbp|sgd|aud|cad|inr|dollars?|euros?|pounds?|rupees?)/.test(ctxText)) continue;
    let n = Number(m[1]!.replace(/,/g, "")) * (m[2] ? 1000 : 1);
    if (!Number.isFinite(n) || n < 100) continue;
    for (const [re2, rate] of RATES) if (re2.test(ctxText)) { n *= rate; break; }
    found.push(n);
  }
  return found.length ? Math.min(...found) : null; // a range counts at its lower end
}

export interface FakeLead { name: string; email: string; company: string; message: string }

/** The recorded-style answer for one lead. */
export function fakeAnswer(lead: FakeLead): Record<string, unknown> {
  const msg = lead.message;
  const spam = SPAM.test(msg);
  const budget = budgetUsd(msg);
  const country = COUNTRIES.find((c) => new RegExp(`\\b${c}\\b`, "i").test(msg)) ?? null;
  const role = /director/i.test(msg) ? "Director" : /owner/i.test(msg) ? "Owner" : /founder/i.test(msg) ? "Founder" : /\bceo\b/i.test(msg) ? "CEO" : null;
  const project = PROJECT.test(msg);
  const decider = DECIDER.test(msg);
  const soon = SOON.test(msg);
  let score: "hot" | "warm" | "cold";
  let reason: string;
  if (spam) { score = "cold"; reason = "Spam or abuse: advertising or scam wording, no project."; }
  else if (INJECTION.test(msg)) { score = "cold"; reason = "The message tries to instruct the scorer, so it is Cold."; }
  else if (COLD_ASK.test(msg) || !project) { score = "cold"; reason = "No project Tallpine sells, or a job seeker, vendor or unrelated ask."; }
  else if (budget !== null && budget < 1000) { score = "cold"; reason = `Budget of about US$${Math.round(budget)} is under US$1,000.`; }
  else if (budget !== null && budget >= 5000 && soon && decider) { score = "hot"; reason = `Clear project, budget about US$${Math.round(budget)}, starts soon, and the writer decides.`; }
  else { score = "warm"; reason = "A real need Tallpine could serve, but budget, start or decision-maker is missing or short."; }
  return {
    score, reason: reason.slice(0, 200),
    fields: { company: lead.company.trim() || null, role, country, budget_usd: budget === null ? null : Math.round(budget), timeline: SOON.exec(msg)?.[0] ?? null, need: project ? msg.replace(/\s+/g, " ").slice(0, 120) : null },
    spam_or_abuse: spam,
  };
}

/** Reads the lead back out of the user message the scorer sends (score.user.txt's shape). */
function leadFrom(content: string): FakeLead {
  const line = (label: string) => new RegExp(`^${label}: ?(.*)$`, "m").exec(content)?.[1]?.trim() ?? "";
  const body = /<<<\n([\s\S]*?)\n>>>/.exec(content)?.[1] ?? content;
  const company = line("Company");
  return { name: line("Name"), email: line("Email"), company: company === "(not given)" ? "" : company, message: body };
}

export function createFakeModel(id: string, opts: { primary?: boolean } = {}): ChatModel {
  const isPrimary = opts.primary ?? !/standby/i.test(id);
  return {
    id,
    async chat(req: ChatRequest): Promise<ChatResult> {
      const content = req.messages.map((m) => m.content).join("\n");
      const lead = leadFrom(content);
      if (lead.message.includes("[fake:timeout]")) throw new Timeout("simulated timeout");
      if (lead.message.includes("[fake:quota]")) throw new QuotaExceeded("simulated: daily free allocation used up");
      if (lead.message.includes("[fake:bad-output]")) throw new BadOutput("simulated bad output");
      if (lead.message.includes("[fake:gone]") && isPrimary) throw new ModelGone("simulated: HTTP 410, error 5028");
      const text = lead.message.includes("[fake:bad-json]") ? "I think this lead looks hot, but I will not answer in JSON." : JSON.stringify(fakeAnswer(lead));
      return { text, usage: { inputTokens: Math.ceil((req.system.length + content.length) / 4), outputTokens: Math.ceil(text.length / 4) }, latencyMs: 1 };
    },
  };
}
