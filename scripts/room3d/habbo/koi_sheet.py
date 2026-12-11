#!/usr/bin/env python3
"""Paint Matteo's koi-pond laptop wallpaper as a tiny looping sprite sheet.

Run from the project root (system Python with Pillow, not Blender):

  python3 scripts/room3d/habbo/koi_sheet.py

Source: the owner's desktop scene
~/Documents/DankMaterialShell/quickshell/Themes/scenes/koi.scene.png (static
pond, lily pads) and koi/koi.frag (palette). The pond is resampled to 32 x 20
px, the fish painted in it are replaced by open water, and four koi swim one
closed loop in FRAMES frames, so the app can step `map.offset` at the idle
tick rate and the loop never jumps. Writes scripts/room3d/habbo/koi-sheet.png
(4 x 2 frames, 128 x 40 px, nearest filtered in the app). export.py embeds it
in public/room3d/habbo/props/matteo/laptop.glb as the `detail-koi` texture.
"""
import math
import os

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
SCENE = os.path.expanduser('~/Documents/DankMaterialShell/quickshell/Themes/scenes/koi.scene.png')
OUT = os.path.join(HERE, 'koi-sheet.png')
FW, FH = 32, 20
COLS, ROWS = 4, 2
FRAMES = COLS * ROWS

# koi.frag palette (PAL[]): deep water, mid water, cream, orange, red, pink
WATER = [(0x12, 0x21, 0x2a), (0x18, 0x33, 0x39)]
CREAM = (0xec, 0xe6, 0xd6)
ORANGE = (0xf0, 0xa2, 0x4a)
RED = (0xc9, 0x58, 0x2c)
PINK = (0xe4, 0x8a, 0xa6)
SHADOW = (0x0e, 0x13, 0x19)

# (centre x, centre y, radius x, radius y, phase, body, spot)
FISH = [
    (16.0, 10.0, 9.0, 4.5, 0.0, ORANGE, CREAM),
    (16.0, 10.0, 7.0, 3.5, 0.5, CREAM, RED),
    (15.0, 9.5, 10.0, 5.0, 0.25, RED, CREAM),
    (17.0, 10.5, 5.5, 3.0, 0.75, ORANGE, RED),
]


def background():
    scene = Image.open(SCENE).convert('RGB')
    small = scene.resize((FW, FH), Image.BOX)
    px = small.load()
    # the open water is the dark middle of the scene; repaint it so the koi
    # baked into the still picture do not double the animated ones
    for y in range(FH):
        for x in range(FW):
            u, v = (x + 0.5) / FW, (y + 0.5) / FH
            if 0.14 < u < 0.86 and 0.18 < v < 0.82:
                px[x, y] = WATER[(x * 3 + y * 5) % 11 == 0]
    return small


def paint_frame(base, k):
    frame = base.copy()
    px = frame.load()
    t = k / FRAMES
    for cx, cy, rx, ry, phase, body, spot in FISH:
        a = 2 * math.pi * (t + phase)
        hx, hy = cx + rx * math.cos(a), cy + ry * math.sin(a)
        # heading along the loop; the tail trails two pixels behind
        dx, dy = -math.sin(a) * rx, math.cos(a) * ry
        norm = math.hypot(dx, dy) or 1.0
        dx, dy = dx / norm, dy / norm
        cells = [(hx, hy, spot), (hx - dx, hy - dy, body), (hx - 2 * dx, hy - 2 * dy, body),
                 (hx - 3 * dx, hy - 3 * dy, SHADOW)]
        for x, y, colour in cells:
            ix, iy = int(round(x)), int(round(y))
            if 0 <= ix < FW and 0 <= iy < FH:
                px[ix, iy] = colour
    # one petal drifting across the pond
    x = int(6 + 20 * t)
    if 0 <= x < FW:
        px[x, 6] = PINK
    return frame


def main():
    base = background()
    sheet = Image.new('RGB', (FW * COLS, FH * ROWS))
    for k in range(FRAMES):
        sheet.paste(paint_frame(base, k), ((k % COLS) * FW, (k // COLS) * FH))
    sheet.save(OUT, optimize=True)
    print(OUT, sheet.size)


if __name__ == '__main__':
    main()
