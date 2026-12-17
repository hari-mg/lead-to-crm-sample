#!/usr/bin/env python3
"""Generate the feature texts from features.json, so no page can list a feature the file does not hold.

Writes:  docs/case-study-features.md   the case study's feature list (benefit first, then the picture)
         docs/upwork-captions.md       one caption per Upwork image
         twin/src/not-in-demo.json and twin/public/not-in-demo.json   the twin's "Not in this demo" lines, by feature id
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MARK = "Sample project, made-up data"


def render_all(data):
    feats = data["features"]
    case = [f"# What the pack does\n\n{MARK}.\n"]
    for f in feats:
        shown = f.get("shown") or {}
        pic = shown.get("screenshot") or shown.get("report") or (f"video at {shown['video_seconds']} s" if shown.get("video_seconds") is not None else "")
        case.append(f"## {f['name']}\n\n{f['benefit']}\n\n![{f['name']}]({pic})\n")
        case.append(("Try it in the live demo.\n" if f["in_demo"] else f"{f['not_in_demo_line']}\n"))
    case.append("\n[Try the live demo] [Get the workflow pack] [Watch the walkthrough]\n")
    caps = [f"# Upwork image captions\n\n{MARK}. One image per feature; the title text is written on the image.\n"]
    for i, f in enumerate(feats, 1):
        caps.append(f"{i}. **{f['name']}.** {f['benefit']} ({MARK}.)")
    twin = {f["id"]: f["not_in_demo_line"] for f in feats if not f["in_demo"]}
    return {
        "docs/case-study-features.md": "\n".join(case),
        "docs/upwork-captions.md": "\n".join(caps) + "\n",
        "twin/src/not-in-demo.json": json.dumps(twin, indent=2, ensure_ascii=False) + "\n",
        "twin/public/not-in-demo.json": json.dumps(twin, indent=2, ensure_ascii=False) + "\n",  # the page loads this copy
    }


def main():
    data = json.loads((ROOT / "features.json").read_text(encoding="utf-8"))
    for rel, text in render_all(data).items():
        p = ROOT / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(text, encoding="utf-8")
        print("wrote", rel)


if __name__ == "__main__":
    sys.exit(main())
