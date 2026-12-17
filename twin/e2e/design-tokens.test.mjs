// The token test (D-61, DESIGN.md, product-build checklist d2): the look comes only from DESIGN.md. Colours, fonts, font sizes, corner radii and animation
// times in the twin's CSS, the video cards' CSS, the twin's scripts and its page must be the ones DESIGN.md lists.
// Needs no browser and no server:  node --test twin/e2e/design-tokens.test.mjs   (from the repo root, or  node --test e2e/design-tokens.test.mjs  in twin/)
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { checkCss, checkScript, componentContrast, contrast, parseFrontMatter, readDesign } from "../scripts/design-tokens.mjs";

const here = import.meta.dirname;
const read = (p) => fs.readFileSync(path.resolve(here, p), "utf8");
const md = read("../../DESIGN.md");
const design = readDesign(md);
const CSS_FILES = [["public/tokens.css", "../public/tokens.css"], ["public/app.css", "../public/app.css"], ["public/panel.css", "../public/panel.css"], ["video/cards.css", "../../video/cards.css"]];
const css = () => CSS_FILES.map(([name, p]) => ({ name, css: read(p) }));
const withExtra = (extra) => [...css(), { name: "extra", css: extra }];
const jsFiles = fs.readdirSync(path.resolve(here, "../public/js")).filter((f) => f.endsWith(".js")).map((f) => [`public/js/${f}`, `../public/js/${f}`]).concat([["public/theme-boot.js", "../public/theme-boot.js"]]);

describe("DESIGN.md itself", () => {
  test("has the two themes with the same colour names, and every colour is a hex value or one rgba scrim", () => {
    assert.deepEqual(Object.keys(design.dark).sort(), Object.keys(design.light).sort());
    for (const v of [...Object.values(design.light), ...Object.values(design.dark)]) assert.match(v, /^(#[0-9A-F]{6}|rgba\([\d., ]+\))$/);
  });
  test("lists the sections of Google's DESIGN.md format in their order", () => {
    const order = ["Overview", "Colors", "Typography", "Layout", "Elevation & Depth", "Shapes", "Motion", "Voice & Content Strategy", "Components", "Do's and Don'ts"];
    assert.deepEqual([...md.matchAll(/^## (.+)$/gm)].map((m) => m[1]), order);
  });
  test("every component's text on its ground passes WCAG AA 4.5:1 (the DESIGN.md linter's contrast-ratio rule)", () => {
    const rows = componentContrast(design);
    assert.ok(rows.length >= 20, `only ${rows.length} component pairs`);
    for (const r of rows) assert.ok(r.ratio >= 4.5, `${r.name} is ${r.ratio.toFixed(2)}:1`);
  });
  test("pairs named in the colour table keep their ratios, light and dark", () => {
    const pairs = [["ink", "frost", "light", 14.14], ["ink", "panel", "light", 15.86], ["soft", "panel", "light", 7.46], ["soft", "chip", "light", 5.95], ["on-spruce", "spruce", "light", 9.2], ["on-slat", "blaze", "light", 5.18], ["on-slat", "ochre", "light", 5.93], ["on-slat", "lake", "light", 6.65], ["frost", "ink", "light", 14.14], ["danger", "danger-soft", "light", 6.78], ["ochre", "sand", "light", 5.28],
      ["ink", "frost", "dark", 14.48], ["ink", "panel", "dark", 12.92], ["soft", "panel", "dark", 7.74], ["on-spruce", "spruce", "dark", 4.95], ["on-slat", "blaze", "dark", 8.56], ["on-slat", "ochre", "dark", 7.94], ["on-slat", "lake", "dark", 8.32], ["danger", "danger-soft", "dark", 8.97], ["ochre", "sand", "dark", 6.66]];
    for (const [a, b, theme, want] of pairs) assert.ok(Math.abs(contrast(design[theme][a], design[theme][b]) - want) < 0.02, `${a} on ${b} (${theme}) should be ${want}`);
    // a field edge and a card outline that must be seen need 3:1 on the panel and on the page ground
    for (const theme of ["light", "dark"]) for (const ground of ["panel", "frost"]) assert.ok(contrast(design[theme].edge, design[theme][ground]) >= 3, `edge on ${ground} (${theme}) is below 3:1`);
    // line is a divider only: it must stay below 3:1 so nobody mistakes it for a control edge
    assert.ok(contrast(design.light.line, design.light.panel) < 3);
    // a score colour is a ground, never text on a card in the dark theme (it would fail on the panel as small text if on-slat were used as ground): on-slat on the dark slats passes, soft text is not used on them
    assert.ok(contrast(design.dark["on-slat"], design.dark.blaze) >= 4.5);
  });
  test("reads the front matter the way the checks assume", () => {
    assert.equal(parseFrontMatter(md).rounded.card, "14px");
    assert.deepEqual(design.durations, ["150ms", "200ms", "400ms", "900ms"]);
  });
});

describe("the code uses only what DESIGN.md lists", () => {
  test("twin and video CSS: no colour, font, size, radius or animation time outside DESIGN.md", () => assert.deepEqual(checkCss(css(), design), []));
  test("twin scripts and index.html: no colour literal, no inline style, no font family", () => {
    const bad = [...jsFiles.flatMap(([n, p]) => checkScript(n, read(p))), ...checkScript("public/index.html", read("../public/index.html"), true)];
    assert.deepEqual(bad, []);
  });
});

describe("the check itself catches each kind of departure (a check that cannot fail proves nothing)", () => {
  const any = (c) => checkCss(withExtra(c), design);
  const has = (list, word) => list.some((m) => m.includes(word));
  test("a colour literal in a rule", () => assert.ok(has(any(".x{color:#123456}"), "colour literal")));
  test("a named colour", () => assert.ok(has(any(".x{background:white}"), "colour literal")));
  test("rgba in a border", () => assert.ok(has(any(".x{border:1px solid rgba(0,0,0,.2)}"), "colour literal")));
  test("a changed token value", () => assert.ok(has(checkCss(css().map((f) => ({ ...f, css: f.css.replace(design.light.blaze, "#C2410D") })), design), "--c-blaze")));
  test("a font family that is not a token", () => assert.ok(has(any(".x{font-family:Arial}"), "font family")));
  test("a pixel font size", () => assert.ok(has(any(".x{font-size:19px}"), "font size")));
  test("a font shorthand", () => assert.ok(has(any(".x{font:700 20px sans-serif}"), "shorthand")));
  test("a radius that is not a token", () => assert.ok(has(any(".x{border-radius:9px}"), "radius")));
  test("a shadow", () => assert.ok(has(any(".x{box-shadow:0 1px 2px var(--c-ink)}"), "shadow")));
  test("an animation time that is not listed, and motion outside the no-preference query", () => {
    assert.ok(has(any("@media (prefers-reduced-motion: no-preference){.x{transition:color 300ms}}"), "300ms"));
    assert.ok(has(any(".x{transition:color 150ms}"), "prefers-reduced-motion"));
  });
  test("a font face for a family that DESIGN.md does not list", () => assert.ok(has(any("@font-face{font-family:Rogue;src:url(x.woff2)}"), "Rogue")));
  test("a script with a colour literal or an inline style, a page with a style attribute or a style block", () => {
    assert.ok(checkScript("x.js", 'el.style.color = "red"; const c = "#abcdef";').length >= 2);
    assert.ok(checkScript("x.html", '<p style="color:red">x</p>', true).length >= 1);
    assert.ok(checkScript("x.html", "<style>p{margin:0}</style>", true).length >= 1);
    assert.deepEqual(checkScript("x.js", 'el.style.setProperty("--fill", "40");'), []);
  });
  test("a colour in DESIGN.md that the CSS never uses", () => assert.ok(has(checkCss(css().map((f) => ({ ...f, css: f.css.replaceAll("var(--c-sand)", "var(--c-ink)") })), design), "never uses it")));
});
