#!/usr/bin/env python3
"""Compose the seated lineup from the strips lineup-capture.mjs saved.

    python3 -I scripts/room3d/habbo/lineup_compose.py \
        --dir design-shots/characters/lineup --out design-shots/characters/lineup.png

One column per person: the face photo crop from refs.json on top, then for
each azimuth and scale the actual-size crop (device pixels) with a
nearest-neighbour enlargement under it.
"""

import argparse
import json
import os

from PIL import Image, ImageDraw, ImageFont, ImageOps

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "../../.."))

BG = (247, 244, 236)
INK = (35, 35, 32)
MUTED = (105, 103, 95)
BORDER = (214, 208, 194)
EMPTY = (227, 224, 215)
FB = "/usr/share/fonts/TTF/DejaVuSans-Bold.ttf"
FR = "/usr/share/fonts/TTF/DejaVuSans.ttf"

LEFT = 250
M = 40
GAP = 18
PHOTO_H = 200


def font(size, bold=False):
    return ImageFont.truetype(FB if bold else FR, size)


def face_photo(key, refs, height):
    entries = refs.get(key, [])
    for entry in entries:
        box = entry.get("face")
        if not box:
            continue
        source = ImageOps.exif_transpose(Image.open(os.path.join(ROOT, entry["photo"])))
        crop = source.convert("RGB").crop(tuple(int(v) for v in box))
        width = max(1, round(crop.width * height / crop.height))
        return crop.resize((width, height), Image.LANCZOS)
    return None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dir", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument(
        "--refs", default=os.path.join(ROOT, "design-shots/characters/refs.json")
    )
    parser.add_argument("--title", default="Seated lineup · in-room pixel pass")
    args = parser.parse_args()

    with open(os.path.join(args.dir, "meta.json"), encoding="utf-8") as handle:
        meta = json.load(handle)
    refs = {}
    if os.path.exists(args.refs):
        with open(args.refs, encoding="utf-8") as handle:
            refs = json.load(handle)

    people = meta["people"]
    strips = meta["strips"]
    col_w = max(round(s["slotPx"]) * s["enlarge"] for s in strips)
    col_w = max(col_w, 200)

    def crops(strip):
        image = Image.open(os.path.join(args.dir, strip["file"])).convert("RGB")
        half = strip["slotPx"] / 2
        out = []
        for centre in strip["centres"]:
            x0 = max(0, round(centre - half))
            x1 = min(image.width, round(centre + half))
            out.append(image.crop((x0, 0, x1, image.height)))
        return out

    # Row heights.
    rows = []
    azimuths = []
    for strip in strips:
        if strip["azimuth"] not in azimuths:
            azimuths.append(strip["azimuth"])
    for az in azimuths:
        rows.append(("section", f"azimuth {az}°"))
        for strip in strips:
            if strip["azimuth"] == az:
                rows.append(("strip", strip))

    height = M + 60 + 34 + PHOTO_H + 30
    for kind, value in rows:
        if kind == "section":
            height += 56
        else:
            height += value["height"] * (1 + value["enlarge"]) + 3 * GAP
    height += M
    width = LEFT + len(people) * (col_w + GAP) + M

    sheet = Image.new("RGB", (width, height), BG)
    draw = ImageDraw.Draw(sheet)
    draw.text((M, M), args.title, font=font(40, True), fill=INK)

    y = M + 60
    for index, (key, name) in enumerate(people):
        x = LEFT + index * (col_w + GAP)
        draw.text((x + col_w / 2, y), name, font=font(24, True), fill=INK, anchor="mt")
        photo = face_photo(key, refs, PHOTO_H)
        if photo is None:
            draw.rectangle((x, y + 34, x + col_w, y + 34 + PHOTO_H), fill=EMPTY)
            draw.text(
                (x + col_w / 2, y + 34 + PHOTO_H / 2),
                "no photo",
                font=font(18),
                fill=MUTED,
                anchor="mm",
            )
        else:
            if photo.width > col_w:
                photo = photo.crop(
                    ((photo.width - col_w) // 2, 0, (photo.width + col_w) // 2, PHOTO_H)
                )
            sheet.paste(photo, (x + (col_w - photo.width) // 2, y + 34))
    draw.text((M, y + 34), "photo", font=font(20, True), fill=MUTED)
    y += 34 + PHOTO_H + 30

    for kind, value in rows:
        if kind == "section":
            draw.text((M, y + 10), value, font=font(30, True), fill=INK)
            draw.line((M, y + 50, width - M, y + 50), fill=BORDER, width=2)
            y += 56
            continue
        strip = value
        caption = strip["caption"]
        words = caption.split(" · ")
        draw.text((M, y + 6), words[0], font=font(18, True), fill=INK)
        for line, text in enumerate(words[1:]):
            draw.text((M, y + 32 + line * 24), text, font=font(16), fill=MUTED)
        draw.text(
            (M, y + strip["height"] + GAP + 6),
            f"{strip['enlarge']}x nearest",
            font=font(16),
            fill=MUTED,
        )
        for index, crop in enumerate(crops(strip)):
            x = LEFT + index * (col_w + GAP)
            sheet.paste(crop, (x + (col_w - crop.width) // 2, y))
            big = crop.resize(
                (crop.width * strip["enlarge"], crop.height * strip["enlarge"]),
                Image.NEAREST,
            )
            sheet.paste(big, (x + (col_w - big.width) // 2, y + crop.height + GAP))
        y += strip["height"] * (1 + strip["enlarge"]) + 3 * GAP

    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    sheet.save(args.out)
    print(f"wrote {args.out} ({sheet.width}x{sheet.height})")


if __name__ == "__main__":
    main()
