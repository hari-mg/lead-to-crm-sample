// Crops the control room's raw captures (video/stills/raw/) into the stills the script uses: it keeps the header row
// and the rows a shot is about, and hides older test rows and Slack's "new messages" banner. Strips are stacked with a
// visible gap, so a crop is never passed off as one continuous view. Run from the repo root:  node video/make_crops.mjs
import { chromium } from "../twin/node_modules/playwright-core/index.mjs";
import { writeFileSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
// [output, source, strips as [y0, y1] in source pixels]
const jobs = JSON.parse(readFileSync(join(here, "crops.json"), "utf8"));
const browser = await chromium.launch({ channel: "chrome" });
for (const j of jobs) {
  const w = j.width;
  // a strip is [y0, y1] of j.source, or [y0, y1, "other.png"] to take it from another raw capture
  const b64 = (f) => readFileSync(join(here, "stills", "raw", f)).toString("base64");
  const strips = j.strips.map(([y0, y1, f]) => `<div class=s style="height:${y1 - y0}px;background-image:url(data:image/png;base64,${b64(f || j.source)});background-position:0 -${y0}px"></div>`).join(`<div class=gap></div>`);
  const h = j.strips.reduce((a, [y0, y1]) => a + (y1 - y0), 0) + 8 * (j.strips.length - 1);
  const html = `<style>body{margin:0;background:#fff}.s{width:${w}px;background-repeat:no-repeat}.gap{height:8px;background:repeating-linear-gradient(90deg,#9aa 0 6px,#fff 6px 12px)}</style>${strips}`;
  const pg = await browser.newPage({ viewport: { width: w, height: h } });
  await pg.setContent(html);
  await pg.screenshot({ path: join(here, "stills", j.out) });
  console.log(j.out, w + "x" + h);
  await pg.close();
}
await browser.close();
