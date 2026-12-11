"""The legacy per-person atlas painters, extracted from export.py (task T2).

paint_atlas() paints one person's 128 x 128 atlas the way the hand-built glbs
need it; texture_for() packs it into a Blender image. Runs inside Blender.
"""

import math
import os
import shutil
import tempfile

import bpy

from .face import face_grid
from .palette import G
from .tex import (ANDREA_PRINT_SUB, JACKET_SIDE, JACKET_WHITE, TEX_CELLS, TEX_IMAGES,
                  TexCanvas, tex_rgb)

TEX_DIR = None


def cleanup():
    """Remove the scratch folder texture_for() wrote its PNGs into."""
    global TEX_DIR
    if TEX_DIR is not None:
        shutil.rmtree(TEX_DIR, ignore_errors=True)
        TEX_DIR = None


def paint_atlas(key, look):
    """Paint one person's atlas. Matteo and Lorenzo carry painted jackets."""
    canvas = TexCanvas()
    skin = tex_rgb(G[look.get('skin', 'skin')][1])
    hair = tex_rgb(G[look.get('hair', 'h-lor')][1])
    eye = tex_rgb(look.get('eye', G['bezel'][1]))
    palette = {
        'b': hair,
        'w': tex_rgb(G['eyew'][1]),
        'p': eye,
        'n': tex_rgb(G[{'skin': 'skin-o', 'skin-o': 'skin-t', 'skin-t': 'skin-t',
                        'skin-p': 'skin-t'}
                      .get(look.get('skin', 'skin'), 'skin-o')][1]),
        'm': tex_rgb(look.get('mouth', G['lip'][1])),
        'B': tex_rgb(look.get('brow', '#6B4A36')),
        'k': tex_rgb(look.get('lashcol', '#2E211C')),
        'r': tex_rgb(look.get('lip_light', '#D99893')),
        'l': tex_rgb(G['blush'][1]),
        'g': tex_rgb(look.get('gcol', G['plastic'][1])),
    }
    face = TEX_CELLS['face']
    canvas.cell_rect(face, 0, 0, 32, 64, skin)
    grid = face_grid(look)
    scale = 4
    for row in range(16):
        for col in range(8):
            ch = grid[row][col]
            if ch in palette:
                canvas.cell_rect(face, col * scale, row * scale,
                                 (col + 1) * scale, (row + 1) * scale, palette[ch])

    if key == 'matteo':
        paint_jacket(canvas, look)
    elif key == 'lorenzo':
        paint_shirt_lorenzo(canvas, look)
    elif key == 'andrea':
        paint_hoodie_print(canvas, look)
    elif key == 'marco':
        paint_tee_marco(canvas, look)
    elif key == 'elia':
        paint_shirt_elia(canvas, look)
    elif key == 'desensi':
        paint_shirt_desensi(canvas, look)
    return canvas


def paint_hoodie_print(canvas, look):
    """Andrea's hoodie print: a few yellow script pixels across the chest.

    The hoodie body keeps its flat palette colour; only the sub-rect of the
    torso-front cell that the printed decal samples is painted, so no other
    box of his atlas changes.
    """
    cell = TEX_CELLS['torso-front']
    u0, v0, u1, v1 = ANDREA_PRINT_SUB
    cw = cell[2] - cell[0]
    ch = cell[3] - cell[1]
    bx0, by0 = u0 * cw, v0 * ch
    w, h = (u1 - u0) * cw, (v1 - v0) * ch
    canvas.cell_rect(cell, int(u0 * cw), int(v0 * ch), int(u1 * cw) + 1,
                     int(v1 * ch) + 1, tex_rgb(G['a-hood'][1]))
    yellow = tex_rgb('#F2CE4A')
    yellow_d = tex_rgb('#D5AE2C')

    def px(x, y, colour=yellow):
        canvas.cell_rect(cell, int(bx0 + x), int(by0 + y),
                         int(bx0 + x) + 1, int(by0 + y) + 1, colour)

    # A short cursive line, gently rising: the word reads as a yellow script
    # smear at room scale, like the print in the photo.
    for x in range(2, int(w) - 2):
        t = (x - 2) / max(1.0, w - 4)
        y = 3.2 + 2.0 * math.sin(t * math.pi * 3.4) + 1.4 * t
        px(x, y, yellow_d if x % 6 == 0 else yellow)
        px(x, y + 1)
    # two ascenders and a loop, the tall letters of the script
    for ax, top in ((0.16, 13), (0.58, 14)):
        for s in range(3, top):
            px(int(w * ax) + 1, s)
            px(int(w * ax) + 2, s)
        for s in range(2):
            px(int(w * ax) + 2 + s, top - 1)
    # a dot over the tail
    px(int(w * 0.80), int(h) - 3)
    px(int(w * 0.80) + 1, int(h) - 3)


def paint_shirt_lorenzo(canvas, look):
    """Lorenzo's plain heather-grey crew-neck tee, and the ink on his left arm.

    The sleeve cell is the bare arm, painted skin first, laid along the arm
    from the wrist (row 0) to the sleeve hem (row 64), the elbow at
    ELBOW_V (row ~40), whether the arm hangs or lies on the desk (see
    Part.uv_along). From the wrist up: the watch, the sun burst, the coiled
    snake on the forearm, then two thin lines above the elbow. Marks are
    broken so skin shows between them.
    """
    grey = tex_rgb('#8E8F91')
    heather_d = tex_rgb('#85868A')
    heather_l = tex_rgb('#999A9C')
    rib = tex_rgb('#7D7E80')
    skin = tex_rgb(G[look.get('skin', 'skin')][1])
    # soft blue-black ink, a step lighter than the watch, so the marks read
    # as a tattoo on skin and never as a dark sleeve at room size
    ink = tex_rgb('#68606A')
    ink_l = tex_rgb('#766E77')

    for name in ('torso-front', 'torso-back', 'side', 'shoulder'):
        cell = TEX_CELLS[name]
        w, h = cell[2] - cell[0], cell[3] - cell[1]
        canvas.cell_rect(cell, 0, 0, w, h, grey)
        if name in ('torso-front', 'torso-back'):
            # heather: a sparse speckle that survives nearest sampling as
            # slightly uneven grey, never as a print
            for y in range(1, h, 3):
                for x in range((y * 5) % 7, w, 7):
                    canvas.cell_rect(cell, x, y, x + 1, y + 1,
                                     heather_d if (x + y) % 2 else heather_l)
            # crew-neck rib, the collar band right under the neck
            canvas.cell_rect(cell, 7, h - 2, w - 7, h, rib)

    sleeve = TEX_CELLS['sleeve']
    canvas.cell_rect(sleeve, 0, 0, 32, 64, skin)
    watch = tex_rgb('#1E1E22')

    # two thin diagonal lines wrapping above the elbow, dashed where the arm
    # turns away from the camera
    for y0, gaps in ((45, (4, 24)), (51, (12, 29))):
        for x in range(32):
            if any(g <= x <= g + 2 for g in gaps):
                continue
            y = y0 + int(round(x * 0.09))
            canvas.cell_rect(sleeve, x, y, x + 1, y + 2,
                             ink_l if (x + y0) % 9 == 0 else ink)

    def arc(cx, cy, rx, ry, a0, a1, width, skip=()):
        steps = 40
        for i in range(steps + 1):
            t = i / steps
            if any(a <= t <= b for a, b in skip):
                continue
            a = a0 + (a1 - a0) * t
            x = cx + rx * math.cos(a)
            y = cy + ry * math.sin(a)
            canvas.cell_rect(sleeve, int(x - width / 2), int(y - width / 2),
                             int(x + width / 2) + 1, int(y + width / 2) + 1, ink)

    # the coiled snake: broken loops from below the elbow to the wrist, with
    # wide skin gaps so it never joins into a solid dark sleeve
    arc(16, 33, 11, 4.5, math.radians(200), math.radians(500), 2.0,
        ((0.22, 0.40), (0.62, 0.78)))
    arc(16, 26, 11.5, 4.5, math.radians(20), math.radians(330), 2.0,
        ((0.16, 0.34), (0.56, 0.70), (0.88, 0.96)))
    arc(16, 19, 10, 4.0, math.radians(200), math.radians(500), 2.0,
        ((0.20, 0.38), (0.66, 0.82)))

    # small sun burst between the snake and the watch: a one-texel centre
    # with eight single-texel rays, kept open so it never merges with the
    # watch into one dark lump on the seated forearm
    cx, cy = 16.0, 11.0
    canvas.cell_rect(sleeve, int(cx), int(cy), int(cx) + 1, int(cy) + 1, ink)
    for k in range(8):
        a = k * math.pi / 4 + 0.2
        x = cx + math.cos(a) * 3.5
        y = cy + math.sin(a) * 3.5
        canvas.cell_rect(sleeve, int(x), int(y), int(x) + 1, int(y) + 1, ink)

    # the black watch: a dark band right at the wrist, plus a small round face
    canvas.cell_rect(sleeve, 0, 1, 32, 5, watch)
    canvas.cell_rect(sleeve, 14, 0, 19, 6, watch)


def paint_tee_marco(canvas, look):
    """Marco's light grey crew-neck tee and its dark chest print.

    The tee body is one textured box: the torso cells are painted grey with a
    faint heather, a darker rib at the neckline and, on the front, three short
    rows of blocky dark letters and a small round emblem. At room scale this
    reads as the arc of type and the skull print on his shirt, never as noise.
    """
    grey = tex_rgb('#B9B9B6')
    grey_l = tex_rgb('#C3C3C0')
    grey_d = tex_rgb('#A9A9A6')
    rib = tex_rgb('#9C9C98')
    ink = tex_rgb('#3B3C40')
    ink_l = tex_rgb('#4E4F54')

    for name in ('torso-front', 'torso-back', 'side', 'shoulder'):
        cell = TEX_CELLS[name]
        w, h = cell[2] - cell[0], cell[3] - cell[1]
        canvas.cell_rect(cell, 0, 0, w, h, grey)
        # sparse heather speckle, the same trick as Lorenzo's tee
        for y in range(1, h, 4):
            for x in range((y * 3) % 9, w, 9):
                canvas.cell_rect(cell, x, y, x + 1, y + 1,
                                 grey_d if (x + y) % 2 else grey_l)
    for name in ('torso-front', 'torso-back'):
        cell = TEX_CELLS[name]
        w, h = cell[2] - cell[0], cell[3] - cell[1]
        canvas.cell_rect(cell, 8, h - 2, w - 8, h, rib)

    cell = TEX_CELLS['torso-front']

    def letters(x0, y0, count, w=4, h=5, gap=1):
        """A row of blocky letters: dark blocks with a one-texel notch, so the
        row breaks into type instead of a solid bar."""
        for k in range(count):
            lx = x0 + k * (w + gap)
            canvas.cell_rect(cell, lx, y0, lx + w, y0 + h,
                             ink_l if k % 3 == 1 else ink)
            canvas.cell_rect(cell, lx + w - 1, y0 + h - 3, lx + w, y0 + h - 1,
                             grey_d)
            if k % 2:
                canvas.cell_rect(cell, lx, y0 + 1, lx + 1, y0 + 2, grey_d)

    # the arc over the chest and a shorter line under it
    letters(13, 48, 8, w=4, h=5, gap=1)
    letters(20, 39, 6, w=4, h=5, gap=2)

    # small round emblem under the type: a dark disc with a lighter cross,
    # the skull mark from the photo
    cx, cy, r = 32, 28, 5
    for y in range(cy - r, cy + r + 1):
        for x in range(cx - r, cx + r + 1):
            if (x - cx) ** 2 + (y - cy) ** 2 <= r * r:
                canvas.cell_rect(cell, x, y, x + 1, y + 1, ink)
    canvas.cell_rect(cell, cx - 1, cy - 3, cx + 1, cy + 3, grey_d)
    canvas.cell_rect(cell, cx - 3, cy - 1, cx + 3, cy + 1, grey_d)


def paint_shirt_elia(canvas, look):
    """Elia's dark red and black plaid flannel shirt.

    One buffalo check painted into the torso cells that the shirt box samples:
    a burgundy ground, black crossings and a thin lighter red line every eight
    texels, which lands at about two art pixels per check at room scale. The
    black jacket stays flat and covers most of it, so only the open front
    shows the check.
    """
    base = tex_rgb('#8A3340')
    dark = tex_rgb('#4A1A22')
    black = tex_rgb('#180D10')
    light = tex_rgb('#9C4450')
    bright = tex_rgb('#B45A60')
    for name in ('torso-front', 'torso-back', 'side', 'shoulder'):
        cell = TEX_CELLS[name]
        w, h = cell[2] - cell[0], cell[3] - cell[1]
        canvas.cell_rect(cell, 0, 0, w, h, base)
        for y in range(h):
            for x in range(w):
                bx, by = x % 8, y % 8
                colour = base
                if bx < 2 and by < 2:
                    colour = black
                elif bx < 2 or by < 2:
                    colour = dark
                elif bx == 6 or by == 6:
                    colour = light
                if bx == 6 and by == 6:
                    colour = bright
                if colour is not base:
                    canvas.cell_rect(cell, x, y, x + 1, y + 1, colour)


def paint_shirt_desensi(canvas, look):
    """De Sensi's mustard and navy checked flannel shirt.

    A large buffalo check painted across the torso and sleeve cells: an ochre
    ground, navy bands crossing it (the crossings darkest) and a thin lighter
    line through the open squares. One period is twelve texels, about three
    art pixels at room scale, so the check still reads in the room view. The
    button line is separate flat geometry and stays on top.
    """
    ochre = tex_rgb('#B07A2E')
    ochre_light = tex_rgb('#D2A45C')
    navy = tex_rgb('#2C3A55')
    navy_dark = tex_rgb('#1E2A40')
    for name in ('torso-front', 'torso-back', 'side', 'shoulder', 'sleeve'):
        cell = TEX_CELLS[name]
        w, h = cell[2] - cell[0], cell[3] - cell[1]
        for y in range(h):
            for x in range(w):
                bx, by = x % 12, y % 12
                navy_x, navy_y = bx < 3, by < 3
                if navy_x and navy_y:
                    colour = navy_dark
                elif navy_x or navy_y:
                    colour = navy
                else:
                    colour = ochre
                if not navy_x and not navy_y and (bx == 8 or by == 8):
                    colour = ochre_light
                canvas.cell_rect(cell, x, y, x + 1, y + 1, colour)


def paint_jacket(canvas, look):
    white = tex_rgb(G['m-white'][1])
    teal = tex_rgb(G['m-teal'][1])
    teal_dark = tex_rgb(G['m-teal-dd'][1])
    blue = tex_rgb(G['m-print-b'][1])
    blue_light = tex_rgb(G['m-print-l'][1])
    black = tex_rgb(G['m-print-k'][1])

    def shard(cell, ax, az, bx, bz, t, offset, length, width, angle, colour):
        """One sharp triangular shard on the raglan band at `t`."""
        px = ax + (bx - ax) * t
        pz = az + (bz - az) * t
        band = math.atan2(bz - az, bx - ax)
        ang = band + math.radians(angle)
        dx, dz = math.cos(ang), math.sin(ang)
        nx, nz = -dz, dx
        px += nx * offset
        pz += nz * offset
        hl, hw = length / 2, width / 2
        pts = [(px + dx * hl, pz + dz * hl),
               (px - dx * hl + nx * hw, pz - dz * hl + nz * hw),
               (px - dx * hl - nx * hw, pz - dz * hl - nz * hw)]
        canvas.cell_poly(cell, pts, colour)

    for name in ('torso-front', 'torso-back'):
        cell = TEX_CELLS[name]
        w, h = cell[2] - cell[0], cell[3] - cell[1]
        # White body above the chevron, grey-teal below it: the boundary
        # starts at mid-belly in the centre and rises to the armpits.
        canvas.cell_rect(cell, 0, 0, w, h, white)
        for x in range(w):
            edge = JACKET_WHITE + (JACKET_SIDE - JACKET_WHITE) * abs(2 * (x + 0.5) / w - 1)
            canvas.cell_rect(cell, x, 0, x + 1, int(round(edge * h)), teal)
        # the raglan band: a line from the collar down to each armpit,
        # printed with angular shards in blue-violet, light violet and black
        for sx in (-1, 1):
            ax, az = 32 + sx * 6.4, 56.0
            bx, bz = 32 + sx * 21.5, 38.5
            for t, offset, length, width, angle, colour in (
                    (0.10, -2, 11, 5, 26, blue), (0.25, 3, 9, 4, -30, black),
                    (0.40, -3, 13, 6, 20, blue_light), (0.55, 2, 8, 4, -22, blue),
                    (0.70, -2, 10, 5, 30, black), (0.84, 3, 7, 3, -18, blue_light),
                    (0.94, -1, 6, 3, 24, blue)):
                shard(cell, ax, az, bx, bz, t, offset, length, width, angle, colour)
        # the small white logo on the wearer's left chest, below the V
        canvas.cell_rect(cell, 45, int(JACKET_WHITE * 64) + 2,
                         48, int(JACKET_WHITE * 64) + 6, white)
        canvas.cell_rect(cell, 47, int(JACKET_WHITE * 64) + 2,
                         48, int(JACKET_WHITE * 64) + 4, teal)
        canvas.cell_rect(cell, 0, 0, w, 2, teal_dark)

    sleeve = TEX_CELLS['sleeve']
    w, h = sleeve[2] - sleeve[0], sleeve[3] - sleeve[1]
    split = int(round((1 - 0.55) * h))
    canvas.cell_rect(sleeve, 0, 0, w, h, white)
    canvas.cell_rect(sleeve, 0, 0, w, split, teal)
    canvas.cell_rect(sleeve, 0, split - 1, w, split + 1, teal_dark)
    for t, offset, length, width, angle, colour in (
            (0.26, -2, 10, 4, 24, blue), (0.42, 2, 8, 3, -28, black),
            (0.58, -2, 11, 5, 18, blue_light), (0.74, 2, 8, 3, 32, blue),
            (0.88, -1, 6, 3, -20, black)):
        shard(sleeve, 2, 27, 30, 36, t, offset, length, width, angle, colour)

    side = TEX_CELLS['side']
    w, h = side[2] - side[0], side[3] - side[1]
    canvas.cell_rect(side, 0, 0, w, h, white)
    canvas.cell_rect(side, 0, 0, w, int(round(JACKET_SIDE * h)), teal)
    shoulder = TEX_CELLS['shoulder']
    w, h = shoulder[2] - shoulder[0], shoulder[3] - shoulder[1]
    canvas.cell_rect(shoulder, 0, 0, w, h, white)
    canvas.cell_poly(shoulder, [(8, 10), (20, 14), (14, 4), (4, 2)], blue)
    canvas.cell_poly(shoulder, [(20, 40), (28, 44), (22, 30), (16, 28)], black)


def texture_for(key, look):
    """Build, pack and cache the atlas image for one person."""
    global TEX_DIR
    if key in TEX_IMAGES:
        return TEX_IMAGES[key]
    if TEX_DIR is None:
        TEX_DIR = tempfile.mkdtemp(prefix='habbo-tex-')
    path = os.path.join(TEX_DIR, key + '.png')
    paint_atlas(key, look).save(path)
    image = bpy.data.images.load(path, check_existing=False)
    image.name = 'tex-' + key
    image.colorspace_settings.name = 'sRGB'
    image.pack()
    TEX_IMAGES[key] = image
    return image
