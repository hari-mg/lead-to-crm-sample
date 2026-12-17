// Shared page state. One object, plus a tiny event bus so the modules do not import each other in circles.
export const state = {
  labels: {}, notInDemo: {}, config: null, ready: null,
  leads: [], budget: null,
  loaded: false, loading: true, loadError: false, offline: false,
  pending: null,      // the visitor's lead while it is being sent and scored
  sending: false,
  mine: new Map(),    // the visitor's own leads as the server last answered (kept if a refresh is briefly behind)
  steps: new Map(),   // steps per lead id, from the answer to a send
  dups: new Set(),    // ids that were answered "Updated existing lead" in this visit
  recorded: null,     // the recorded run from a cap-reached answer
  updatedAt: null,
};
const bus = new EventTarget();
export const on = (type, fn) => bus.addEventListener(type, fn);
export const emit = (type, detail) => bus.dispatchEvent(new CustomEvent(type, { detail }));

/** The visitor's lead while it is on its way: shown on the board at once, before the answer. */
export function pendingAsLead(p) {
  return {
    id: "pending", pending: true, seeded: false, name: p.name, email: p.email, company: p.company, message: p.message,
    source: "website form", status: "pending", score: null, label: "Scoring", owner: null, fields: null, updated_at: null,
    reason: "The AI is reading it now.",
  };
}
