"""Build the hair/beard/moustache audit report from the before and after sheets.

Usage: python3 -I scripts/characters/hair-audit-report.py <round-dir>

<round-dir> holds before/, after/ (from render-hair-audit.mjs + hair-audit-sheets.py)
and verdict.json (list of {id, cat, status, problem, fix}). Writes:
  VERDICT.md        one table per category
  cmp/<id>.png      before above after (close-up and room rows), per part
  report.html       relative <img> tags; make it self-contained with
                    scripts/room3d/inline-report.py
"""
import html
import json
import pathlib
import sys

from PIL import Image, ImageDraw

root = pathlib.Path(sys.argv[1])
verdict = json.loads((root / "verdict.json").read_text())
cmp_dir = root / "cmp"
cmp_dir.mkdir(exist_ok=True)

CATS = [("hair", "Hair"), ("beard", "Beards"), ("moustache", "Moustaches")]
STATUS_ORDER = ["new", "reworked", "fixed", "deprecated", "unchanged"]
ROWS_H = 772  # close-up row + room row of a part sheet
CROP_W = 1240


def crop(path):
    if not path.is_file():
        return None
    im = Image.open(path).convert("RGB")
    return im.crop((0, 0, min(CROP_W, im.width), min(ROWS_H, im.height)))


def compose(pid):
    before = crop(root / "before" / "parts" / f"{pid}.png")
    after = crop(root / "after" / "parts" / f"{pid}.png")
    if after is None and before is None:
        return None
    pad = 28
    h = (before.height if before else 60) + (after.height if after else 60) + pad * 2
    sheet = Image.new("RGB", (CROP_W, h), (247, 244, 237))
    d = ImageDraw.Draw(sheet)
    y = 0
    d.text((12, 8), f"{pid}: BEFORE" + ("" if before else " (new part, nothing before)"), fill=(40, 40, 40))
    y += pad
    if before:
        sheet.paste(before, (0, y))
        y += before.height
    d.text((12, y + 8), f"{pid}: AFTER" + ("" if after else " (deprecated, not rendered)"), fill=(40, 40, 40))
    y += pad
    if after:
        sheet.paste(after, (0, y))
    out = cmp_dir / f"{pid}.png"
    sheet.save(out, optimize=True)
    return out


# VERDICT.md
md = ["# W3 verdict: hair, beards and moustaches", "",
      "Round 2026-12-11. Status: new, reworked, fixed, deprecated, unchanged.", ""]
for cat, title in CATS:
    items = [e for e in verdict if e["cat"] == cat]
    items.sort(key=lambda e: (STATUS_ORDER.index(e["status"]), e["id"]))
    md += [f"## {title}", "", "| Part id | Status | Problem | Fix |", "|---|---|---|---|"]
    for e in items:
        md.append(f"| {e['id']} | {e['status']} | {e['problem']} | {e['fix']} |")
    md.append("")
(root / "VERDICT.md").write_text("\n".join(md))

# report.html
css = """body{font:15px/1.45 system-ui,sans-serif;background:#f7f4ed;color:#222;margin:0;padding:24px;max-width:1300px}
h1{margin:0 0 4px}h2{margin-top:40px;border-bottom:2px solid #ccc}h3{margin:28px 0 4px}
.tag{display:inline-block;padding:1px 8px;border-radius:9px;font-size:12px;color:#fff;margin-left:8px}
.new{background:#2a7d3f}.reworked{background:#b5651d}.fixed{background:#2f6fa8}.deprecated{background:#777}.unchanged{background:#aaa}
img{max-width:100%;height:auto;image-rendering:pixelated;border:1px solid #ddd;background:#fff}
p.note{margin:2px 0}table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:4px 8px;text-align:left;vertical-align:top}"""
h = [f"<!doctype html><meta charset=utf-8><title>W3 hair audit</title><style>{css}</style>",
     "<h1>W3: hair, beard and moustache audit</h1>",
     "<p>Round 2026-12-11. Each part: before above, after below. Close-up row (4 directions) and room-size row (4 directions).</p>",
     "<h2>Overview</h2>"]
for cat, title in CATS:
    h.append(f"<h3>{title}</h3>")
    for kind in ("before", "after"):
        for p in sorted((root / kind).glob(f"contact-{cat}*.png")):
            h.append(f"<p class=note>{kind}: {p.name}</p><img loading=lazy src=\"{kind}/{p.name}\">")
h.append("<h3>After: every hair under cap, bandana and sweatband</h3>")
if (root / "after" / "hats-all.png").is_file():
    h.append('<img src="after/hats-all.png">')
for cat, title in CATS:
    h.append(f"<h2>{title}, part by part</h2>")
    items = [e for e in verdict if e["cat"] == cat]
    items.sort(key=lambda e: (STATUS_ORDER.index(e["status"]), e["id"]))
    for e in items:
        h.append(f"<h3>{html.escape(e['id'])}<span class='tag {e['status']}'>{e['status']}</span></h3>")
        h.append(f"<p class=note><b>Problem:</b> {html.escape(e['problem'])}</p>")
        h.append(f"<p class=note><b>Fix:</b> {html.escape(e['fix'])}</p>")
        if e["status"] == "unchanged":
            continue
        out = compose(e["id"])
        if out:
            h.append(f'<img loading=lazy src="cmp/{out.name}">')
(root / "report.html").write_text("\n".join(h))
print("wrote VERDICT.md and report.html")
