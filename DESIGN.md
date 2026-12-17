---
version: alpha
name: The Trail Board (Tallpine Studio lead-to-CRM, sample 2)
description: A trailhead notice board. Every lead is a signpost with a pointed slat, the nine steps are a trail of waymarks. Spruce green, blaze orange, ochre and lake blue on frost. Chosen by Hari on 2026-12-16 (A, The Trail Board) from three mockups.
colors:
  light:
    frost: "#EDF3F3"
    panel: "#FFFFFF"
    chip: "#DCE8E8"
    ink: "#0E2626"
    soft: "#3E5A5A"
    line: "#B8CBCB"
    edge: "#6A8484"
    bar: "#1D4F4F"
    spruce: "#1D4F4F"
    on-spruce: "#FFFFFF"
    blaze: "#C2410C"
    ochre: "#8A5A00"
    lake: "#3F6078"
    on-slat: "#FFFFFF"
    danger: "#A11D1D"
    danger-soft: "#FDECEA"
    sand: "#FBF1DA"
    scrim: "rgba(14, 38, 38, 0.5)"
  dark:
    frost: "#0D2020"
    panel: "#142A2A"
    chip: "#1D3A3A"
    ink: "#E4F0F0"
    soft: "#A9BEBE"
    line: "#2B4A4A"
    edge: "#668A8A"
    bar: "#0A3535"
    spruce: "#2F7B7B"
    on-spruce: "#FFFFFF"
    blaze: "#FF9A66"
    ochre: "#D9A441"
    lake: "#8FB6D1"
    on-slat: "#0A1A1A"
    danger: "#FFB4AB"
    danger-soft: "#3D1C19"
    sand: "#2E2610"
    scrim: "rgba(0, 0, 0, 0.65)"
typography:
  head-font:
    fontFamily: '"Overpass", system-ui, sans-serif'
  body-font:
    fontFamily: '"Overpass", system-ui, sans-serif'
  scale:
    micro: 0.8125rem
    small: 0.875rem
    note: 0.9375rem
    ui: 1rem
    body: 1.0625rem
    lead: 1.125rem
    wordmark: 1.1875rem
    section: 1.25rem
    name: 1.375rem
    drawer: 1.5rem
    title: 1.625rem
    display: "clamp(1.75rem, 3.2vw, 2.25rem)"
    card-small: 1.1875rem
    card-text: 1.4375rem
    card-sub: 2.125rem
    card-stat: 1.875rem
    card-head: 4rem
    card-display: 7.375rem
rounded:
  tag: 4px
  control: 10px
  slat: 10px 0 0 10px
  card: 14px
  pill: 999px
  round: 50%
spacing:
  unit: 4px
  steps: [4, 8, 12, 16, 24, 32, 48]
motion:
  quick:
    duration: 150ms
    timingFunction: ease
  drawer:
    duration: 200ms
    timingFunction: ease-out
  drop:
    duration: 400ms
    timingFunction: cubic-bezier(0.2, 0.8, 0.2, 1)
  working:
    duration: 900ms
    timingFunction: linear
components:
  page:
    backgroundColor: "{colors.light.frost}"
    textColor: "{colors.light.ink}"
  page-dark:
    backgroundColor: "{colors.dark.frost}"
    textColor: "{colors.dark.ink}"
  page-secondary:
    backgroundColor: "{colors.light.frost}"
    textColor: "{colors.light.soft}"
  page-secondary-dark:
    backgroundColor: "{colors.dark.frost}"
    textColor: "{colors.dark.soft}"
  card:
    backgroundColor: "{colors.light.panel}"
    textColor: "{colors.light.ink}"
    rounded: "{rounded.card}"
  card-dark:
    backgroundColor: "{colors.dark.panel}"
    textColor: "{colors.dark.ink}"
    rounded: "{rounded.card}"
  card-secondary:
    backgroundColor: "{colors.light.panel}"
    textColor: "{colors.light.soft}"
  card-secondary-dark:
    backgroundColor: "{colors.dark.panel}"
    textColor: "{colors.dark.soft}"
  bar:
    backgroundColor: "{colors.light.bar}"
    textColor: "{colors.light.on-spruce}"
  bar-dark:
    backgroundColor: "{colors.dark.bar}"
    textColor: "{colors.dark.on-spruce}"
  button-primary:
    backgroundColor: "{colors.light.spruce}"
    textColor: "{colors.light.on-spruce}"
    rounded: "{rounded.control}"
    height: 48px
  button-primary-dark:
    backgroundColor: "{colors.dark.spruce}"
    textColor: "{colors.dark.on-spruce}"
    rounded: "{rounded.control}"
    height: 48px
  chip:
    backgroundColor: "{colors.light.chip}"
    textColor: "{colors.light.ink}"
    rounded: "{rounded.pill}"
  chip-dark:
    backgroundColor: "{colors.dark.chip}"
    textColor: "{colors.dark.ink}"
    rounded: "{rounded.pill}"
  chip-secondary:
    backgroundColor: "{colors.light.chip}"
    textColor: "{colors.light.soft}"
  chip-secondary-dark:
    backgroundColor: "{colors.dark.chip}"
    textColor: "{colors.dark.soft}"
  slat-hot:
    backgroundColor: "{colors.light.blaze}"
    textColor: "{colors.light.on-slat}"
    rounded: "{rounded.slat}"
  slat-hot-dark:
    backgroundColor: "{colors.dark.blaze}"
    textColor: "{colors.dark.on-slat}"
    rounded: "{rounded.slat}"
  slat-warm:
    backgroundColor: "{colors.light.ochre}"
    textColor: "{colors.light.on-slat}"
    rounded: "{rounded.slat}"
  slat-warm-dark:
    backgroundColor: "{colors.dark.ochre}"
    textColor: "{colors.dark.on-slat}"
    rounded: "{rounded.slat}"
  slat-cold:
    backgroundColor: "{colors.light.lake}"
    textColor: "{colors.light.on-slat}"
    rounded: "{rounded.slat}"
  slat-cold-dark:
    backgroundColor: "{colors.dark.lake}"
    textColor: "{colors.dark.on-slat}"
    rounded: "{rounded.slat}"
  slat-review:
    backgroundColor: "{colors.light.ink}"
    textColor: "{colors.light.frost}"
    rounded: "{rounded.slat}"
  slat-review-dark:
    backgroundColor: "{colors.dark.ink}"
    textColor: "{colors.dark.frost}"
    rounded: "{rounded.slat}"
  slat-quiet:
    backgroundColor: "{colors.light.chip}"
    textColor: "{colors.light.soft}"
    rounded: "{rounded.slat}"
  slat-quiet-dark:
    backgroundColor: "{colors.dark.chip}"
    textColor: "{colors.dark.soft}"
    rounded: "{rounded.slat}"
  notice-error:
    backgroundColor: "{colors.light.danger-soft}"
    textColor: "{colors.light.danger}"
  notice-error-dark:
    backgroundColor: "{colors.dark.danger-soft}"
    textColor: "{colors.dark.danger}"
  notice-warn:
    backgroundColor: "{colors.light.sand}"
    textColor: "{colors.light.ochre}"
  notice-warn-dark:
    backgroundColor: "{colors.dark.sand}"
    textColor: "{colors.dark.ochre}"
  toast:
    backgroundColor: "{colors.light.ink}"
    textColor: "{colors.light.frost}"
  toast-dark:
    backgroundColor: "{colors.dark.ink}"
    textColor: "{colors.dark.frost}"
---

# The Trail Board: design system for sample 2 (lead to CRM)

This file is the source of the look. The token test (`twin/e2e/design-tokens.test.mjs`) fails when the twin's CSS, the video card CSS, the twin's script or its page uses a colour, a font family, a font size, a corner radius or an animation time that is not listed above. A review finding about the look changes this file in the same turn. Format: Google's DESIGN.md (alpha), checked by hand against its spec (https://github.com/google-labs-code/design.md/blob/main/docs/spec.md, as sample 1 read it on 2026-12-14); the `@google/design.md` linter was not run (an install, not approved).

## Overview

**Idea.** A trailhead notice board. Tallpine is a pine, so the page is a piece of trail signage: every lead is a signpost with a pointed slat whose colour and word give its score, and the nine steps a lead goes through are a trail of waymarks. The first seconds should say: this team knows which way each enquiry should go.

**Who judges it.** A client choosing a freelancer for an AI build, in about a minute, on a laptop or a phone. They should see a designed product, not a template, and understand the score without reading a legend.

**Differences from the other samples.** Sample 1 is The Counter (lamp yellow and soot, slab serif). Agam is cool grey with bright blue. The site's V round is sky and navy. This one is spruce, frost and signage orange on one family, Overpass, which was drawn for highway and trail signs.

**Memorable element.** The pointed slat. Everything else is quiet.

**Honest weak points (shown to Hari when he picked).** It can read as a ranger station; its spruce is the nearest of the three directions to a green on one of the site's unchosen rounds (round Q), moved toward teal; the video title card is quiet in its lower third.

## Colors

Computed contrast (WCAG 2.x; the token test recomputes the component pairs on every run):

| Pair | Light | Dark | Use |
|---|---|---|---|
| ink on frost | 14.14 | 14.48 | body text |
| ink on panel | 15.86 | 12.92 | text on cards |
| soft on panel | 7.46 | 7.74 | secondary text |
| soft on chip | 5.95 | 6.28 | quiet slat, secondary chip |
| on-spruce on spruce | 9.20 | 4.95 | primary button |
| on-slat on blaze (Hot) | 5.18 | 8.56 | Hot slat |
| on-slat on ochre (Warm) | 5.93 | 7.94 | Warm slat |
| on-slat on lake (Cold) | 6.65 | 8.32 | Cold slat |
| frost on ink (Needs review) | 14.14 | 14.48 | review slat |
| danger on danger-soft | 6.78 | 8.97 | error notice |
| ochre on sand | 5.28 | 6.66 | warning notice |
| edge on panel | 4.00 | 3.99 | field and card edges (needs 3:1) |

Rules:
- **The three score colours are slat grounds, never text colours on a card.** Hot is blaze, Warm is ochre, Cold is lake; text on them is always `on-slat` (white in light, near-black in dark). The score is always a word and a shape beside the colour, never colour alone: Hot a flame, Warm a sun, Cold a snowflake everywhere: the board, the drawer, the buttons and the video cards use the same three line icons.
- **Needs review** is an ink slat (a dark one, frost text) with a square. **Spam** and **sending** are quiet slats (chip ground, soft text). None of these is a score colour.
- **Danger** is only for errors and invalid fields, always with the word "Error" or a message and an icon; it is a deeper red than blaze and never a score. **Sand** with ochre text is only for warnings and the offline banner.
- **Line** is a divider only (about 1.7:1 on panel). Anything that must be seen to be used, such as a field edge, a card outline or a focus ring, uses `edge` (4:1) or `ink`.
- Header and drawer heads use `bar` with `on-spruce` text; in the dark theme the bar is darker than the primary button so the header sits back.
- Focus ring: 3 px `ink` with 2 px offset, `on-spruce` on the bar.
- Dark theme: frost is night teal, panel is raised, the score colours become light tints with near-black text, buttons keep the spruce ground with white text.
- No gradients. Skeleton blocks are flat chip colour.

## Typography

- **Overpass** (Red Hat's open typeface, drawn for highway and trail signage; SIL Open Font Licence) at 400, 600, 700 and 800, for headings and text alike. Self-hosted from `/fonts/` (no request to another site), `font-display: swap`, fallback `system-ui, sans-serif`. Files and source: `twin/public/fonts/NOTICE.txt`.
- Sizes are in `rem` so text size follows the browser setting. Body is 1.0625rem (17 px) with 1.5 line height; names and section headings 800.
- Sentence case everywhere: no tracked all-caps labels, no mid-dots, no arrows on links; buttons start with a verb.
- Tabular figures for counts and times.
- Never set the `font:` shorthand (it hides the size from the token test): write `font-family`, `font-size`, `font-weight`, `line-height`.
- The `card-*` sizes are for the 1280 × 720 video cards only.

## Layout

- **Header:** a spruce bar across the full width: round white mark with the pine, the studio name, the sample mark ("Sample project, made-up data") as a frost pill under it; the links (icon plus word) and the theme choice sit at the right.
- **Page:** content width 1400 px with 32 px side padding (16 px on a phone). A heading and one line, then a two-column grid on a laptop: the form on the left at 400 px, the lead board on the right. On a phone they stack, form first.
- **Form:** a "notice" card with a spruce head ("Send a lead"). Sample lead buttons are three outlined pills in their score colours; the selected one fills.
- **Board:** each lead is a signpost row: the slat (score word, shape and colour) at the left with its point toward the lead, then the name and company, the one-sentence reason, and at the right the owner, when and where it came from. On a laptop the rows are the rows of a real table so a screen reader reads it as one; on a phone each lead is a card with the slat on top. A new lead drops into the top of the board once (400 ms), with a spruce outline that stays.
- **Lead drawer:** opens from the right, 560 px wide, a spruce head, the lead's facts, then "The trail this lead took": a dashed line with a waymark circle per step, a tick when done. The four stand-in panels (CRM, sheet, Slack, email) sit under it, each labelled "Shown here, not a real tool".
- **Spacing:** 4 px unit, steps 4, 8, 12, 16, 24, 32, 48; not checked by the token test, judged by eye.
- **Print:** header links, the form, the drawer and the toast are hidden.
- **Video cards (1280 × 720):** title: a post and three slats; model card: the swap table on the left, three guarantee lines as pointed slats on the right; end card: spruce ground, two frost pointed slats as the "Live demo" and "Setup guide" words.
- **Designed for the finished product, not for today's data:** a board with 60 leads, long names, a client's own owners and score names, and a client's own colours swapped in through the tokens (the slat colours are the only ones tied to meaning).

## Elevation & Depth

None. No shadows and no blur. Depth is a 2 px outline (`line` for resting cards, `edge` for fields, `spruce` for the lead you just sent) and the pointed slat. The only translucent colour is the scrim behind the drawer.

## Shapes

Controls 10 px, cards 14 px, tags 4 px, pills and owner chips fully round, waymarks and the brand mark circles. The slat is square on its right and rounded 10 px on its left, with a 22 px point made by a clip path (the polygon is the one allowed use of fixed pixel geometry). Nothing else.

## Motion

Only in answer to the user or to something arriving: a 150 ms colour change on buttons and links; the drawer slides in 200 ms; a lead that arrives drops into the top of the board once (400 ms); the "sending" spinner turns once per 900 ms while a request is open. No skeleton shimmer, no parallax, no scroll reveals. Every animation and transition sits inside `prefers-reduced-motion: no-preference`; with reduced motion the drawer appears at once, the new lead is simply there and the spinner is still.

## Voice & Content Strategy

Plain words, short sentences, no jargon, no exclamation marks. Names fixed with Hari: "Lead board", "Send a lead", "The trail this lead took", "What this demo leaves out", "Sample project, made-up data". Score words are Hot, Warm, Cold, Needs review, "Cold, spam". Every page carries "Tallpine Studio (fictional) is a made-up agency. This is a sample project with made-up data, not client work." No contact details anywhere. Nothing claims a feature that is not built (D-59).

## Components

| Component | Rule |
|---|---|
| Header bar | `bar` ground, `on-spruce` text, white mark. Links have an icon and a word, 44 px tall. |
| Notice card (form) | `panel`, 2 px `edge` outline, 14 px corners, `bar` head. |
| Primary button | `spruce` ground, `on-spruce` text, 10 px corners, 48 px tall, a verb ("Send lead"). One per screen area. |
| Sample pill | transparent with a 2 px outline in the score colour and the score colour as text on panel; the chosen one fills with `on-slat` text. |
| Field | `panel` ground, 2 px `edge` outline, 10 px corners, visible label above, help below, error below in `danger` with the word "Error:". |
| Signpost row | `panel`, 2 px `line` outline, 14 px corners; slat on the left; opens the drawer; the lead you sent has a `spruce` outline. |
| Slat | score ground, `on-slat` text, 10 px rounded left end, 22 px point on the right, 22 px shape beside the word. |
| Owner chip | `chip` ground, `ink` text, a round initial in `spruce`. |
| Meter | 8 px bar, `chip` track, `spruce` fill, the sentence above it says how much is left. |
| Waymark | 32 px circle, `spruce` ground, white tick; a failed step is `danger`, a skipped step is `chip` with a dash. |
| Notice | `danger-soft` with `danger` text and an icon for errors; `sand` with `ochre` text for warnings; `chip` ground with `ink` text and a 2 px `spruce` outline for success (spruce text on the dark chip would fail contrast). |
| Toast | `ink` ground, `frost` text, bottom centre, 200 ms in. |

## Do's and Don'ts

Do:
- Say the score in a word, a shape and a colour, in that order of importance.
- Keep one memorable thing, the slat; keep everything around it flat and quiet.
- Use `edge`, never `line`, for anything a person must see to use.
- Change this file first when a review asks for a different look, then the CSS.

Don't:
- Don't put blaze, ochre or lake in body text or headings, and don't use the score colours for anything but scores.
- Don't use danger red for a Hot lead or blaze orange for an error.
- Don't add shadows, gradients, blur or a second typeface.
- Don't use tracked all-caps labels, mid-dot meta strings, arrows on links, or numbered markers on anything that is not a sequence (the nine steps are one).
- Don't set colours, sizes or fonts in script or in the page (`style=` attributes); set a class.
- Don't make a screen that needs a caveat to look right: designed for 60 leads, not 7.
