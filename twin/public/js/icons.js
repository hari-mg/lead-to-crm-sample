// One icon set (outline) built as SVG elements. The score icons differ by shape as well as colour: a flame (Hot), a sun (Warm), a snowflake (Cold); Needs review, spam and sending keep their own shapes.
const NS = "http://www.w3.org/2000/svg";
const D = (d, extra = {}) => ["path", { d, ...extra }];
const FILL = { fill: "currentColor", stroke: "none" };
export const ICONS = {
  check: [D("M20 6 9 17l-5-5")],
  minus: [D("M5 12h14")],
  cross: [D("M18 6 6 18M6 6l12 12")],
  dot: [["circle", { cx: 12, cy: 12, r: 2, ...FILL }]],
  info: [["circle", { cx: 12, cy: 12, r: 9 }], D("M12 11v5M12 8h.01")],
  alert: [D("M12 3 2.5 20h19z"), D("M12 10v4M12 17h.01")],
  stop: [["circle", { cx: 12, cy: 12, r: 9 }], D("m6 6 12 12")],
  send: [D("m5 12 14-7-5 15-3-6z")],
  spinner: [D("M12 3a9 9 0 1 0 9 9")],
  lock: [["rect", { x: 5, y: 11, width: 14, height: 9, rx: 2 }], D("M8 11V8a4 4 0 0 1 8 0v3")],
  // score shapes
  "shape-hot": [D("M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 .3 1.2 1 2 2 2 0-3-.5-5 1-8z")],
  "shape-warm": [["circle", { cx: 12, cy: 12, r: 4 }], D("M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4")],
  "shape-cold": [D("M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9")],
  "shape-review": [["rect", { x: 4, y: 4, width: 16, height: 16, rx: 3, ...FILL }]],
  "shape-spam": [["circle", { cx: 12, cy: 12, r: 8 }], D("m6.5 6.5 11 11")],
  "shape-pending": [["circle", { cx: 12, cy: 12, r: 8, "stroke-dasharray": "3 3" }]],
};
export function icon(name, cls = "") {
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  if (cls) svg.setAttribute("class", cls);
  for (const [tag, attrs] of ICONS[name] ?? []) {
    const node = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    svg.append(node);
  }
  return svg;
}
