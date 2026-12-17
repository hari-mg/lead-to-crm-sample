// The token check behind e2e/design-tokens.test.mjs: DESIGN.md is the only source of colours, fonts, font sizes, corner radii and animation times.
// Adapted from sample 1's scripts/design-tokens.ts (doc-qa, written 2026-12-14): the same reader for the subset of YAML that DESIGN.md's front matter uses
// and the same CSS reader, in plain JavaScript, taking several CSS files at once (tokens.css, app.css, panel.css, the video card CSS).
// What differs from sample 1: the twin's boot script always sets data-theme to light or dark, so only the [data-theme="dark"] block is required, not a
// prefers-color-scheme copy; custom properties other than the tokens are allowed from a short list; no packages: Node's own string handling.

export function parseFrontMatter(md) {
  const m = /^---\n([\s\S]*?)\n---\n/.exec(md);
  if (!m) throw new Error("DESIGN.md has no front matter");
  const root = {};
  const stack = [{ indent: -1, node: root }];
  for (const raw of m[1].split("\n")) {
    if (!raw.trim() || raw.trim().startsWith("#")) continue;
    const indent = raw.length - raw.trimStart().length;
    const kv = /^(\S[^:]*):\s*(.*)$/.exec(raw.trim());
    if (!kv) throw new Error(`cannot read front matter line: ${raw}`);
    while (stack.length > 1 && stack[stack.length - 1].indent >= indent) stack.pop();
    const parent = stack[stack.length - 1].node;
    const [, key, valueRaw] = kv;
    if (valueRaw === "") { const child = {}; parent[key] = child; stack.push({ indent, node: child }); continue; }
    if (valueRaw.startsWith("[")) { parent[key] = valueRaw.slice(1, -1).split(",").map((s) => s.trim()); continue; }
    parent[key] = valueRaw.replace(/^(["'])([\s\S]*)\1$/, "$2");
  }
  return root;
}

const asMap = (t) => Object.fromEntries(Object.entries(t ?? {}).map(([k, v]) => [k, String(v)]));
export function readDesign(md) {
  const t = parseFrontMatter(md);
  return {
    light: asMap(t.colors.light), dark: asMap(t.colors.dark),
    fonts: { head: String(t.typography["head-font"].fontFamily), body: String(t.typography["body-font"].fontFamily) },
    sizes: asMap(t.typography.scale), radii: asMap(t.rounded),
    durations: Object.values(t.motion).map((m) => String(m.duration)),
    components: Object.fromEntries(Object.entries(t.components).map(([k, v]) => [k, asMap(v)])),
  };
}

// ---------------------------------------------------------------- CSS reader
export function readCss(css) {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules = [], fontFaces = [];
  const decls = (body) => body.split(/;(?![^(]*\))/).map((s) => s.trim()).filter(Boolean).map((s) => { const i = s.indexOf(":"); return { prop: s.slice(0, i).trim().toLowerCase(), value: s.slice(i + 1).trim() }; });
  const walk = (src, context) => {
    let i = 0;
    while (i < src.length) {
      const open = src.indexOf("{", i);
      if (open < 0) break;
      const head = src.slice(i, open).trim();
      let depth = 1, j = open + 1;
      while (j < src.length && depth > 0) { if (src[j] === "{") depth++; else if (src[j] === "}") depth--; j++; }
      const body = src.slice(open + 1, j - 1);
      if (head.startsWith("@font-face")) fontFaces.push(decls(body));
      else if (head.startsWith("@keyframes")) { /* keyframes hold no tokens of their own */ }
      else if (head.startsWith("@")) walk(body, [...context, head.replace(/\s+/g, " ")]);
      else rules.push({ selector: head.replace(/\s+/g, " "), decls: decls(body), context });
      i = j;
    }
  };
  walk(text, []);
  return { rules, fontFaces };
}

const COLOUR_LITERAL = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color-mix|color)\(/i;
const NAMED_COLOUR = /(?<![\w-])(?:white|black|gray|grey|red|green|blue|yellow|orange|purple|pink|brown|silver|gold|navy|teal|maroon|olive|lime|aqua|cyan|magenta|beige|ivory|khaki|salmon|tomato|crimson)(?![\w-])/i;
const COLOUR_PROPS = /^(color|background|background-color|border|border-(top|right|bottom|left)(-color)?|border-color|outline|outline-color|fill|stroke|text-decoration-color|accent-color|caret-color|column-rule|box-shadow|text-shadow)$/;
const isTokenBlock = (r) => r.selector === ":root" || r.selector === ':root[data-theme="dark"]';
const OTHER_PROPS = /^--(fill)$/; // the meter's width, set from script through setProperty

/** `files` is a list of { name, css }. Token blocks may sit in any of them; every file is checked for tokens-only use. */
export function checkCss(files, design) {
  const bad = [];
  const norm = (v) => v.replace(/\s+/g, " ").trim().toLowerCase();
  const parsed = files.map((f) => ({ name: f.name, ...readCss(f.css) }));
  const allRules = parsed.flatMap((p) => p.rules.map((r) => ({ ...r, file: p.name })));
  const fontFaces = parsed.flatMap((p) => p.fontFaces);

  // 1. Token blocks: every colour is defined once per theme with the value DESIGN.md gives it.
  const defined = (sel) => { const m = new Map(); for (const r of allRules.filter(sel)) for (const d of r.decls) if (d.prop.startsWith("--")) m.set(d.prop, norm(d.value)); return m; };
  const lightDefs = defined((r) => r.selector === ":root" && !r.context.length);
  const darkDefs = defined((r) => r.selector === ':root[data-theme="dark"]');
  for (const [name, value] of Object.entries(design.light)) if (lightDefs.get(`--c-${name}`) !== norm(value)) bad.push(`light colour --c-${name} should be ${value} (DESIGN.md), is ${lightDefs.get(`--c-${name}`) ?? "missing"}`);
  for (const [name, value] of Object.entries(design.dark)) if (darkDefs.get(`--c-${name}`) !== norm(value)) bad.push(`dark colour --c-${name} should be ${value} (DESIGN.md), is ${darkDefs.get(`--c-${name}`) ?? "missing"}`);
  const known = new Set(Object.keys(design.light).map((n) => `--c-${n}`));
  for (const defs of [lightDefs, darkDefs]) for (const name of defs.keys()) if (name.startsWith("--c-") && !known.has(name)) bad.push(`${name} is defined in the CSS but is not a colour in DESIGN.md`);

  // 2. Fonts, sizes, radii are defined from DESIGN.md as well.
  if (lightDefs.get("--f-head") !== norm(design.fonts.head)) bad.push(`--f-head should be ${design.fonts.head}`);
  if (lightDefs.get("--f-body") !== norm(design.fonts.body)) bad.push(`--f-body should be ${design.fonts.body}`);
  for (const [name, value] of Object.entries(design.sizes)) if (lightDefs.get(`--fs-${name}`) !== norm(value)) bad.push(`--fs-${name} should be ${value} (DESIGN.md), is ${lightDefs.get(`--fs-${name}`) ?? "missing"}`);
  for (const [name, value] of Object.entries(design.radii)) if (lightDefs.get(`--r-${name}`) !== norm(value)) bad.push(`--r-${name} should be ${value} (DESIGN.md), is ${lightDefs.get(`--r-${name}`) ?? "missing"}`);
  for (const name of lightDefs.keys()) {
    if (name.startsWith("--fs-") && !(name.slice(5) in design.sizes)) bad.push(`${name} is not a size in DESIGN.md`);
    if (name.startsWith("--r-") && !(name.slice(4) in design.radii)) bad.push(`${name} is not a radius in DESIGN.md`);
  }

  // 3. Everywhere else: tokens only.
  const families = [design.fonts.head, design.fonts.body].flatMap((f) => [...f.matchAll(/"([^"]+)"/g)].map((m) => m[1]));
  for (const face of fontFaces) { const fam = face.find((d) => d.prop === "font-family")?.value.replace(/["']/g, "") ?? ""; if (!families.includes(fam)) bad.push(`@font-face names "${fam}", which DESIGN.md does not list`); }
  const motionOk = (r) => r.context.some((c) => c.includes("prefers-reduced-motion: no-preference"));
  for (const r of allRules) {
    for (const d of r.decls) {
      const where = `${r.file}: ${r.selector} { ${d.prop}: ${d.value} }`;
      if (!isTokenBlock(r)) {
        if (d.prop.startsWith("--") && !OTHER_PROPS.test(d.prop)) bad.push(`custom property outside the token blocks: ${where}`);
        if (COLOUR_LITERAL.test(d.value) || (COLOUR_PROPS.test(d.prop) && NAMED_COLOUR.test(d.value))) bad.push(`colour literal: ${where}`);
      }
      if (/^(box-shadow|text-shadow)$/.test(d.prop) && norm(d.value) !== "none") bad.push(`DESIGN.md allows no shadows: ${where}`);
      if (d.prop === "font") bad.push(`font shorthand hides the size from this check: ${where}`);
      if (d.prop === "font-family" && !/^(var\(--f-(head|body)\)|inherit)$/.test(norm(d.value))) bad.push(`font family outside DESIGN.md: ${where}`);
      if (d.prop === "font-size" && !/^(var\(--fs-([a-z-]+)\)|inherit)$/.test(norm(d.value))) bad.push(`font size outside DESIGN.md: ${where}`);
      if (d.prop === "font-size") { const n = /^var\(--fs-([a-z-]+)\)$/.exec(norm(d.value)); if (n && !(n[1] in design.sizes)) bad.push(`font size token not in DESIGN.md: ${where}`); }
      if (/^border(-(top|bottom)-(left|right))?-radius$/.test(d.prop) && !/^(0|none|inherit|(?:(?:var\(--r-[a-z-]+\)|0)\s*)+)$/.test(norm(d.value))) bad.push(`radius outside DESIGN.md: ${where}`);
      if (/^(transition|animation)(-duration)?$/.test(d.prop) && !/^none$/.test(norm(d.value))) {
        if (!motionOk(r)) bad.push(`motion outside prefers-reduced-motion: no-preference: ${where}`);
        for (const t of d.value.matchAll(/(\d*\.?\d+)(ms|s)\b/g)) { const ms = t[2] === "s" ? Number(t[1]) * 1000 : Number(t[1]); if (!design.durations.map((x) => parseFloat(x)).includes(ms)) bad.push(`animation time ${t[0]} is not in DESIGN.md: ${where}`); }
      }
    }
  }
  // 4. No colour in DESIGN.md is left unused (a token nobody uses is drift).
  const all = files.map((f) => f.css).join("\n");
  for (const name of Object.keys(design.light)) if (!new RegExp(`var\\(--c-${name}\\)`).test(all)) bad.push(`colour ${name} is in DESIGN.md but the CSS never uses it`);
  return bad;
}

/** A script or a page: no colour literal, no inline style attribute or property (custom properties set through setProperty are fine), no font family. */
export function checkScript(name, src0, isHtml = false) {
  const bad = [];
  const src = isHtml ? src0.replace(/<!--[\s\S]*?-->/g, "") : src0.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (m) => (m.startsWith("//") && /https?:$/.test(m) ? m : ""));
  if (/#[0-9a-fA-F]{6}\b|\brgba?\(|\bhsla?\(/.test(src)) bad.push(`${name} holds a colour literal`);
  if (/\bstyle\s*=\s*["']|\bstyle:\s*["'`]|\.style\.(?!setProperty)\w+\s*=|\bstyle\.cssText|<style[\s>]/.test(src)) bad.push(`${name} sets an inline style`);
  if (/\bfont-family\s*:/.test(src)) bad.push(`${name} names a font family`);
  return bad;
}

function lum(hex) {
  const h = hex.replace("#", ""), c = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
export function contrast(a, b) { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); }
/** A component's text on its background, from `{colors.light.ink}` references. */
export function componentContrast(design) {
  const ref = (s) => { const m = /^\{colors\.(light|dark)\.([\w-]+)\}$/.exec(s); if (!m) throw new Error(`bad reference ${s}`); return design[m[1]][m[2]]; };
  return Object.entries(design.components).filter(([, c]) => c.backgroundColor && c.textColor).map(([name, c]) => ({ name, ratio: contrast(ref(c.backgroundColor), ref(c.textColor)) }));
}
