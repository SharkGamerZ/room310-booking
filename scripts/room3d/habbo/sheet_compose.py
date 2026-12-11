#!/usr/bin/env python3
"""Compose design-shots/characters/<key>/sheet.png from captured panels.

Run by sheet-capture.mjs (python3 -I), or by hand after a capture:

    python3 -I scripts/room3d/habbo/sheet_compose.py --key matteo

The sheet is 2400 px wide: title, reference photo crops from refs.json, face
close-ups, full-body standing views and the seated model at the app's real
camera size plus a 4x nearest-neighbour enlargement.
"""

import argparse
import json
import os
from datetime import date

from PIL import Image, ImageDraw, ImageFont, ImageOps

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "../../.."))

W = 2400
M = 60
CONTENT = W - 2 * M
GAP = 24

BG = (247, 244, 236)
CARD = (242, 239, 230)
INK = (35, 35, 32)
MUTED = (105, 103, 95)
SOFT = (145, 142, 132)
BORDER = (214, 208, 194)
RULE = (226, 221, 208)
EMPTY = (227, 224, 215)

FB = "/usr/share/fonts/TTF/DejaVuSans-Bold.ttf"
FR = "/usr/share/fonts/TTF/DejaVuSans.ttf"

TITLE_SIZE = 54
DATE_SIZE = 21
SECTION_SIZE = 27
CAPTION_SIZE = 17

MONTHS = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
]


def font(size, bold=False):
    return ImageFont.truetype(FB if bold else FR, size)


def load_meta(key, out_dir):
    path = os.path.join(out_dir, "sheet-meta.json")
    with open(path, encoding="utf-8") as handle:
        return json.load(handle)


def panel_image(out_dir, item, size):
    path = os.path.join(out_dir, item["file"])
    if not os.path.exists(path):
        raise SystemExit(f"missing panel {path}; rerun sheet-capture.mjs")
    image = Image.open(path).convert("RGB")
    if image.size != size:
        raise SystemExit(
            f"{path} is {image.width}x{image.height}, expected {size[0]}x{size[1]}"
        )
    return image


def paste_panel(sheet, draw, image, x, y):
    sheet.paste(image, (x, y))
    draw.rounded_rectangle(
        (x - 1, y - 1, x + image.width, y + image.height),
        radius=3,
        outline=BORDER,
        width=2,
    )


def caption(draw, x, y, text, centered=True):
    f = font(CAPTION_SIZE)
    if centered:
        draw.text((x, y), text, font=f, fill=MUTED, anchor="mt")
    else:
        draw.text((x, y), text, font=f, fill=MUTED)


def section(draw, y, title):
    draw.text((M, y), title, font=font(SECTION_SIZE, True), fill=INK)
    width = draw.textlength(title, font=font(SECTION_SIZE, True))
    line_y = y + 20
    draw.line((M + width + 22, line_y, W - M, line_y), fill=RULE, width=2)
    return y + 48


def reference_row(sheet, draw, y, key, refs, out_dir):
    """Row A: body crops 600 px tall, face crops 300 px tall, side by side."""
    entries = refs.get(key, [])
    top = y
    if not entries:
        box_w, box_h = 420, 600
        draw.rounded_rectangle(
            (M, top, M + box_w, top + box_h),
            radius=4,
            fill=EMPTY,
            outline=BORDER,
            width=2,
        )
        draw.text(
            (M + box_w / 2, top + box_h / 2),
            "no photo yet",
            font=font(24),
            fill=SOFT,
            anchor="mm",
        )
        Image.new("RGB", (box_w, box_h), EMPTY).save(
            os.path.join(out_dir, "reference-none.png")
        )
        caption(draw, M + box_w / 2, top + box_h + 10, "no reference photo")
        return top + 600 + 30

    x = M
    for index, entry in enumerate(entries):
        photo_path = os.path.join(ROOT, entry["photo"])
        if not os.path.exists(photo_path):
            raise SystemExit(f"missing reference photo {photo_path}")
        source = ImageOps.exif_transpose(Image.open(photo_path)).convert("RGB")
        for role in ("body", "face"):
            box = entry.get(role)
            if box is None:
                continue
            x0, y0, x1, y1 = [int(value) for value in box]
            if not (0 <= x0 < x1 <= source.width and 0 <= y0 < y1 <= source.height):
                raise SystemExit(
                    f"{entry['photo']} {role} crop {box} is outside "
                    f"{source.width}x{source.height}"
                )
            target_h = 600 if role == "body" else 300
            crop = source.crop((x0, y0, x1, y1))
            target_w = max(1, round(crop.width * target_h / crop.height))
            image = crop.resize((target_w, target_h), Image.LANCZOS)
            image.save(os.path.join(out_dir, f"reference-{index}-{role}.png"))
            paste_panel(sheet, draw, image, x, top)
            name = os.path.basename(entry["photo"])
            caption(draw, x + target_w / 2, top + target_h + 9, f"{role} · {name}")
            x += target_w + 26
        x += 34
    return top + 600 + 30


def grid_row(sheet, draw, y, items, panel_w, panel_h, columns, out_dir):
    """Equal panels in a centred grid, captions under each."""
    rows = (len(items) + columns - 1) // columns
    grid_w = columns * panel_w + (columns - 1) * GAP
    start_x = M + (CONTENT - grid_w) // 2
    for index, item in enumerate(items):
        col = index % columns
        row = index // columns
        x = start_x + col * (panel_w + GAP)
        top = y + row * (panel_h + 30 + 22)
        image = panel_image(out_dir, item, (panel_w, panel_h))
        paste_panel(sheet, draw, image, x, top)
        caption(draw, x + panel_w / 2, top + panel_h + 9, item["caption"])
    return y + rows * (panel_h + 30) + (rows - 1) * 22


def room_row(sheet, draw, y, items, out_dir):
    """Row D: actual app-size crop and the same crop at 4x nearest neighbour."""
    top = y
    thumb_w, thumb_h = 138, 180
    big_w, big_h = thumb_w * 4, thumb_h * 4
    column_w = big_w
    start_x = M + (CONTENT - (4 * column_w + 3 * GAP)) // 2
    for index, item in enumerate(items):
        x = start_x + index * (column_w + GAP)
        thumb = panel_image(out_dir, item, (thumb_w, thumb_h))
        big = thumb.resize((big_w, big_h), Image.NEAREST)
        big.save(os.path.join(out_dir, item["file"].replace(".png", "-4x.png")))
        thumb_x = x + (column_w - thumb_w) // 2
        paste_panel(sheet, draw, thumb, thumb_x, top)
        caption(
            draw,
            thumb_x + thumb_w / 2,
            top + thumb_h + 9,
            f"{item['caption']} · actual size",
        )
        big_y = top + thumb_h + 32
        paste_panel(sheet, draw, big, x, big_y)
        caption(draw, x + big_w / 2, big_y + big_h + 9, f"{item['caption']} · 4x")
    return top + thumb_h + 32 + big_h + 30


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--key", required=True)
    parser.add_argument("--dir", default=None)
    parser.add_argument("--refs", default=os.path.join(ROOT, "design-shots/characters/refs.json"))
    args = parser.parse_args()

    out_dir = args.dir or os.path.join(ROOT, "design-shots/characters", args.key)
    meta = load_meta(args.key, out_dir)
    with open(args.refs, encoding="utf-8") as handle:
        refs = json.load(handle)

    rows = meta["rows"]
    face = rows.get("face", [])
    body = rows.get("body", [])
    room = rows.get("room", [])
    if not face or not body or not room:
        raise SystemExit("sheet-meta.json is missing face, body or room panels")

    # Row heights, with a caption line under every panel.
    ref_h = 630
    face_h = 2 * (441 + 30) + 22
    body_h = 600 + 30
    room_h = 180 + 32 + 720 + 30
    section_h = 48
    section_gap = 32
    header_h = 48 + 66 + 30
    height = (
        header_h
        + (section_h + ref_h + section_gap)
        + (section_h + face_h + section_gap)
        + (section_h + body_h + section_gap)
        + (section_h + room_h + section_gap)
        + 60
    )

    sheet = Image.new("RGB", (W, height), BG)
    draw = ImageDraw.Draw(sheet)

    title = f"{meta['name']} - character sheet"
    draw.text((M, 48), title, font=font(TITLE_SIZE, True), fill=INK)
    try:
        when = date.fromisoformat(meta["date"])
    except (KeyError, TypeError, ValueError):
        when = date.today()
    date_label = f"{when.day} {MONTHS[when.month - 1]} {when.year}"
    draw.text((W - M, 62), date_label, font=font(DATE_SIZE), fill=MUTED, anchor="ra")

    y = header_h
    y = section(draw, y, "A · Reference")
    y = reference_row(sheet, draw, y, args.key, refs, out_dir) + section_gap

    y = section(draw, y, "B · Face")
    y = grid_row(sheet, draw, y, face, 402, 441, 4, out_dir) + section_gap

    y = section(draw, y, "C · Full body standing")
    y = grid_row(sheet, draw, y, body, 342, 600, 6, out_dir) + section_gap

    y = section(draw, y, "D · In the room")
    y = room_row(sheet, draw, y, room, out_dir) + section_gap

    out = os.path.join(out_dir, "sheet.png")
    sheet.save(out)
    print(f"wrote {out} ({sheet.width}x{sheet.height})")


if __name__ == "__main__":
    main()
