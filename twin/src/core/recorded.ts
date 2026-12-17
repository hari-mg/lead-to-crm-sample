// The labelled recorded run played when the day's AI budget is used up (SPEC 6.5): a real-looking run of a made-up Hot lead,
// written by hand. It is never saved and never a visitor's lead.
import { buildSteps } from "./steps";

export const RECORDED_LABEL = "Recorded run: a sample Hot lead, not your lead";

export function recordedRun() {
  const at = "2026-12-12T09:30:00Z";
  const steps = buildSteps({ status: "scored", score: "hot", owner: "Tom", modelId: "recorded", duplicate: false }).map((s, i) => ({ ...s, seq: i + 1, at }));
  return {
    label: RECORDED_LABEL,
    lead: { name: "Greta Lindqvist", company: "Nordlys Interiors", message: "We need a new online shop for our furniture studio. Budget about 18,000 euros, we want to start next month and I make the final call.", score: "hot", label: "Hot", owner: "Tom", reason: "Online shop is a project Tallpine sells, budget of about US$19,800, starts next month, and the writer decides." },
    steps,
  };
}
