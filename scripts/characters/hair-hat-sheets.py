"""Contact sheets from the panels of render-hair-hat-grid.mjs (round 2026-12-12, stream W20).

Usage: python3 -I scripts/characters/hair-hat-sheets.py <grid-dir> [--scale 2] [--cols 4] [--rows 7] [--colour dark]
                                                         [--head id,id] [--no-blocks]

Reads <grid-dir>/manifest.json and <grid-dir>/panels/<head>/<hair>.<colour>.<view>.png. Writes
<grid-dir>/sheets/<head>.<colour>.<n>.png: one cell per hair (the head crop from the front-left and from the back,
room size, scaled up with nearest neighbour), `--cols` by `--rows` cells per image. The pairs the part index blocks
(`conflicts` in the head part, the rule `validateLook` and the randomizer use) are crossed out in red; `--no-blocks`
draws every cell plain (the "before" sheets).
"""
import json
import pathlib
import sys

from PIL import Image, ImageDraw, ImageFont

PAPER = (247, 244, 236)
INK = (35, 35, 32)
MUTED = (120, 118, 110)
RED = (190, 60, 50)
FONT = ImageFont.load_default(size=12)
# The head region of the 138 x 180 room panel (seated figure), generous enough for the tall hats.
CROP = (24, 0, 116, 104)


ROOT = pathlib.Path(__file__).resolve().parents[2]


def blocked_pairs():
    """{head: [hair, ...]} the part index forbids, the same test as conflictsWith() in validate.ts."""
    index = json.loads((ROOT / 'public/room3d/habbo/parts/index.slim.json').read_text())['parts']

    def hit(source, other):
        for entry in source.get('conflicts', []):
            if entry == other['id'] or (entry.startswith('tag:') and entry[4:] in other.get('tags', [])):
                return True
        return False

    out = {}
    for head in index.values():
        if head['category'] in ('hat', 'headband'):
            out[head['id']] = [h['id'] for h in index.values()
                               if h['category'] == 'hair' and (hit(head, h) or hit(h, head))]
    return out


def arg(name, default):
    if name in sys.argv:
        return sys.argv[sys.argv.index(name) + 1]
    return default


def crop(path, scale):
    im = Image.open(path).convert('RGB').crop(CROP)
    return im.resize((im.width * scale, im.height * scale), Image.NEAREST)


def main():
    root = pathlib.Path(sys.argv[1])
    scale = int(arg('--scale', 2))
    cols = int(arg('--cols', 4))
    rows = int(arg('--rows', 7))
    colours = arg('--colour', 'dark').split(',')
    only = arg('--head', '').split(',') if arg('--head', '') else None
    blocked = {} if '--no-blocks' in sys.argv else blocked_pairs()
    manifest = json.loads((root / 'manifest.json').read_text())
    hairs = manifest['hairs']
    out = root / 'sheets'
    out.mkdir(exist_ok=True)
    cw = (CROP[2] - CROP[0]) * scale
    ch = (CROP[3] - CROP[1]) * scale
    cell_w = cw * 2 + 6
    cell_h = ch + 16
    per = cols * rows
    for head in manifest['heads']:
        if only and head not in only:
            continue
        for colour in colours:
            for page, start in enumerate(range(0, len(hairs), per)):
                chunk = hairs[start:start + per]
                nrows = (len(chunk) + cols - 1) // cols
                sheet = Image.new('RGB', (cols * (cell_w + 8) + 8, nrows * (cell_h + 8) + 22), PAPER)
                draw = ImageDraw.Draw(sheet)
                draw.text((8, 4), f'{head} / {colour}   (left: front-left, right: back)', fill=INK, font=FONT)
                for i, hair in enumerate(chunk):
                    x = 8 + (i % cols) * (cell_w + 8)
                    y = 22 + (i // cols) * (cell_h + 8)
                    bad = hair in blocked.get(head, [])
                    draw.text((x, y), hair + ('  [blocked]' if bad else ''), fill=RED if bad else INK, font=FONT)
                    for k, view in enumerate(('fl', 'back')):
                        f = root / 'panels' / head / f'{hair}.{colour}.{view}.png'
                        if f.exists():
                            sheet.paste(crop(f, scale), (x + k * (cw + 6), y + 16))
                    if bad:
                        draw.line((x, y + 16, x + cell_w, y + 16 + ch), fill=RED, width=2)
                        draw.line((x, y + 16 + ch, x + cell_w, y + 16), fill=RED, width=2)
                name = out / f'{head}.{colour}.{page + 1}.png'
                sheet.save(name)
                print(name)


main()
