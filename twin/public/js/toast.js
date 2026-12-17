// One polite live region. A new toast replaces the old one; it fades out by itself after a few seconds.
import { h, $ } from "./dom.js";
let timer = 0;
export function toast(text, ms = 6000) {
  const region = $("toast-region");
  const el = h("p", { class: "toast", "data-testid": "toast", text });
  region.replaceChildren(el);
  clearTimeout(timer);
  timer = setTimeout(() => { if (region.firstChild === el) region.replaceChildren(); }, ms);
}
