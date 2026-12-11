"""Contact sheets from the panels of render-hair-audit.mjs (round 2026-12-11, stream W3).

Usage: python3 -I scripts/characters/hair-audit-sheets.py <audit-dir> [part-id ...]

Reads <audit-dir>/manifest.json and <audit-dir>/panels/<part>/<job>.<view>.png.
Writes <audit-dir>/parts/<part>.png (one sheet per part) and <audit-dir>/contact-<category>.png
(the four room directions of every part at room size, x2, one row per part, to compare silhouettes).
"""
import json
import pathlib
import sys

from PIL import Image, ImageDraw, ImageFont

PAPER = (247, 244, 236)
INK = (35, 35, 32)
MUTED = (105, 103, 95)
FONT = ImageFont.load_default(size=13)
FONT_S = ImageFont.load_default(size=11)
DIRS = (45, 135, 225, 315)


def load(root, part, job, view):
    f = root / 'panels' / part / f'{job}.{view}.png'
    return Image.open(f).convert('RGB') if f.exists() else None


def paste_row(sheet, x, y, images, gap=8, scale=1):
    for im in images:
        if im is None:
            continue
        if scale != 1:
            im = im.resize((im.width * scale, im.height * scale), Image.NEAREST)
        sheet.paste(im, (x, y))
        x += im.width + gap
    return x


def part_sheet(root, part, entry):
    jobs = entry['jobs']
    rows = []  # (caption, [images], scale)
    rows.append(('close-up, default colours, 4 room directions', [load(root, part, 'main', f'close-{d}') for d in DIRS], 1))
    rows.append(('room size x2, default colours, 4 room directions', [load(root, part, 'main', f'room-{d}') for d in DIRS], 2))
    colour_imgs = []
    for job in jobs:
        if job.startswith('colour-'):
            colour_imgs += [load(root, part, job, 'close-45'), load(root, part, job, 'room-225')]
    rows.append(('colours (dark, blond, ginger, grey): close-up front-left, room back-right', colour_imgs, 1))
    for job in jobs:
        if job.startswith('option-'):
            rows.append((f'option {job[7:]}', [load(root, part, job, v) for v in ('close-45', 'close-225', 'room-45', 'room-225')], 1))
    hats = [j for j in jobs if j.startswith('hat-')]
    if hats:
        imgs = []
        for job in hats:
            imgs += [load(root, part, job, 'close-45'), load(root, part, job, 'close-225')]
        rows.append(('under cap, bandana, sweatband (front-left, back-right)', imgs, 1))
    width = 24
    for _, imgs, scale in rows:
        w = sum((im.width * scale + 8) for im in imgs if im is not None) + 24
        width = max(width, w)
    height = 40
    for _, imgs, scale in rows:
        h = max((im.height * scale for im in imgs if im is not None), default=0)
        height += h + 28
    sheet = Image.new('RGB', (width, height), PAPER)
    d = ImageDraw.Draw(sheet)
    d.text((12, 8), f"{part}  ({entry['category']}, {entry['tris']['seated']} tris)", fill=INK, font=FONT)
    y = 32
    for caption, imgs, scale in rows:
        d.text((12, y), caption, fill=MUTED, font=FONT_S)
        y += 16
        paste_row(sheet, 12, y, imgs, scale=scale)
        y += max((im.height * scale for im in imgs if im is not None), default=0) + 12
    return sheet


def contact_sheet(root, category, parts, manifest):
    cell_w, cell_h = 138 * 2 + 4, 180 * 2
    cols = 4
    label_w = 150
    height = 28 + len(parts) * (cell_h + 6)
    width = label_w + cols * (cell_w // 2 + 10) * 2 // 2
    # one row per part: four room crops at x1 and four close-ups would be too wide; use room crops at x1.5
    scale_w, scale_h = 138 * 3 // 2, 180 * 3 // 2
    width = label_w + len(DIRS) * (scale_w + 6) + 12
    height = 28 + len(parts) * (scale_h + 8)
    sheet = Image.new('RGB', (width, height), PAPER)
    d = ImageDraw.Draw(sheet)
    d.text((8, 6), f'{category}: room size x1.5, directions 45 / 135 / 225 / 315', fill=INK, font=FONT)
    y = 28
    for part in parts:
        d.text((8, y + 4), part, fill=INK, font=FONT)
        d.text((8, y + 22), f"{manifest[part]['tris']['seated']} tris", fill=MUTED, font=FONT_S)
        x = label_w
        for direction in DIRS:
            im = load(root, part, 'main', f'room-{direction}')
            if im is not None:
                im = im.resize((scale_w, scale_h), Image.NEAREST)
                sheet.paste(im, (x, y))
            x += scale_w + 6
        y += scale_h + 8
    return sheet


def main():
    root = pathlib.Path(sys.argv[1])
    only = set(sys.argv[2:])
    manifest = json.loads((root / 'manifest.json').read_text())
    (root / 'parts').mkdir(exist_ok=True)
    for part, entry in manifest.items():
        if only and part not in only:
            continue
        part_sheet(root, part, entry).save(root / 'parts' / f'{part}.png')
    if not only:
        for category in ('hair', 'beard', 'moustache'):
            names = sorted(p for p, e in manifest.items() if e['category'] == category)
            if not names:
                continue
            # 8 rows per sheet keeps each file readable
            for i in range(0, len(names), 8):
                suffix = '' if len(names) <= 8 else f'-{i // 8 + 1}'
                contact_sheet(root, category, names[i:i + 8], manifest).save(root / f'contact-{category}{suffix}.png')


main()
