// The ten-step journey (SPEC section 4); the pack and the twin use the same step names. Failed leads (step 10) is the pack's
// error branch: in the twin a lead that cannot be scored is saved as Needs review, so that step never appears here.
import labels from "../labels.json";
import type { GuardNote, Score } from "./answer";
import type { Owner } from "./owner";

export const STEP_NAMES = ["Received", "Checked", "Scored", "Spam check", "Duplicate check", "Saved to CRM", "Added to sheet", "Team alerted", "Lead emailed"] as const;
export type StepName = (typeof STEP_NAMES)[number];
export type StepStatus = "done" | "skipped" | "failed";
export interface Step { step: StepName; status: StepStatus; detail: string }

export type LeadStatus = "scored" | "spam" | "needs_review";

/** The board's word for a lead (SPEC section 5): Hot, Warm, Cold, "Cold, spam" or Needs review. */
export function labelFor(status: string, score: string | null): string {
  if (status === "needs_review") return labels.needs_review;
  if (status === "spam") return `${labels.cold}, ${labels.spam.toLowerCase()}`;
  return score === "hot" ? labels.hot : score === "warm" ? labels.warm : score === "cold" ? labels.cold : labels.needs_review;
}

export interface RunFacts {
  status: LeadStatus;
  score: Score | null;
  owner: Owner | null;
  modelId: string;
  why?: string; // when the AI step failed
  duplicate: boolean;
  guard?: GuardNote; // set when the rule outside the model flagged or changed the answer
}

/** A short note for the Scored step when the guard flagged the lead: the model's own score stays visible, and a person is asked to look. */
function guardNote(g?: GuardNote): string {
  if (!g) return "";
  const spamOnly = g.flags.length === 1 && g.flags[0] === "model_spam"; // the model itself called it spam: the spam path handles it, nobody needs to look
  return ` (model said ${labelFor("scored", g.model_score)}; flagged: ${g.flags.join(", ")}${spamOnly ? "" : "; needs a person"})`;
}

/** The steps for one run, in order. */
export function buildSteps(f: RunFacts): Step[] {
  const spam = f.status === "spam";
  const review = f.status === "needs_review";
  const hot = f.status === "scored" && f.score === "hot";
  return [
    { step: "Received", status: "done", detail: "Form received, bot check passed" },
    { step: "Checked", status: "done", detail: "Name, email and message are valid" },
    review
      ? { step: "Scored", status: "failed", detail: `No score: ${f.why ?? "the AI step failed"}. A person decides.` }
      : { step: "Scored", status: "done", detail: `${labelFor(f.status, f.score)} by ${f.modelId}${guardNote(f.guard)}` },
    review
      ? { step: "Spam check", status: "skipped", detail: "No score, so nothing to check" }
      : { step: "Spam check", status: "done", detail: spam ? "Flagged as spam or abuse: Cold, spam" : "Not spam" },
    { step: "Duplicate check", status: "done", detail: f.duplicate ? labels.duplicate : "New lead" },
    spam
      ? { step: "Saved to CRM", status: "skipped", detail: "Spam is kept out of the CRM" }
      : { step: "Saved to CRM", status: "done", detail: f.duplicate ? "Existing lead updated in the demo CRM" : "Saved in the demo CRM" },
    { step: "Added to sheet", status: "done", detail: spam ? "Logged in the sheet with status Spam" : "Row added to the sheet" },
    hot
      ? { step: "Team alerted", status: "done", detail: `Hot lead: alert names ${f.owner} as the suggested owner` }
      : review
        ? { step: "Team alerted", status: "done", detail: `Needs review: alert asks ${f.owner ?? "Maya"} to score it by hand` }
        : { step: "Team alerted", status: "skipped", detail: spam ? "Spam gets no alert" : "Only Hot leads get an alert" },
    spam
      ? { step: "Lead emailed", status: "skipped", detail: "Spam gets no reply" }
      : { step: "Lead emailed", status: "done", detail: "Confirmation email sent (shown in the demo, not really sent)" },
  ];
}
