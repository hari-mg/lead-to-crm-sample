// The score as a word plus a shape and a colour (never colour alone).
import { h } from "./dom.js";
import { icon } from "./icons.js";

export function kindOf(l) {
  if (l.pending) return "pending";
  if (l.status === "spam") return "spam";
  if (l.status === "needs_review" || !["hot", "warm", "cold"].includes(l.score)) return "review";
  return l.score;
}
export function chip(l) {
  const kind = kindOf(l);
  return h("span", { class: `chip chip-${kind}` }, icon(`shape-${kind}`), h("span", { text: l.label || (kind === "review" ? "Needs review" : kind) }));
}
