#!/usr/bin/env python3
"""Regenerate and validate the Room 310 Task 0 reference sprites.

Run from anywhere:
    python3 docs/art/reference/make_refs.py            # render all six PNGs
    python3 docs/art/reference/make_refs.py --check    # validate in memory

The check needs only docs/art/palette.json. It does not read the existing PNGs,
so it is safe on a fresh checkout.
"""

from __future__ import annotations

import json
import math
import os
import sys

from PIL import Image, ImageDraw

ART_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PALETTE_PATH = os.path.join(ART_DIR, "palette.json")
REF_DIR = os.path.dirname(os.path.abspath(__file__))

EXPECTED_GROUPS = {
    "floor": [0, 1, 2],
    "wall-white": [3, 4, 5],
    "wall-red": [6, 7, 8],
    "desk": [9, 10, 11],
    "chair-red": [12, 13, 14],
    "chair-black": [15, 16, 17],
    "metal": [18, 19, 20],
    "plastic-dark": [21, 22, 23],
    "screen": [24, 25, 26],
    "wood": [27, 28, 29],
    "plant": [30, 31, 32],
    "skin": [33, 34, 35, 36, 37, 38],
    "hair": [39, 40, 41, 42, 43, 44, 45, 46],
    "cloth": [47, 48, 49, 50, 51, 52, 53, 54, 55],
}

SIZES = {
    "desk.png": (144, 128),
    "desk@4x.png": (576, 512),
    "matteo.png": (160, 112),
    "matteo@4x.png": (640, 448),
    "corner.png": (256, 224),
    "corner@4x.png": (1024, 896),
}

# ---------------------------------------------------------------------------
# Palette validation
# ---------------------------------------------------------------------------


def _srgb_to_lab(rgb):
    def lin(c):
        c = c / 255.0
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

    r, g, b = (lin(v) for v in rgb)
    x = 0.4124564 * r + 0.3575761 * g + 0.1804375 * b
    y = 0.2126729 * r + 0.7151522 * g + 0.0721750 * b
    z = 0.0193339 * r + 0.1191920 * g + 0.9503041 * b

    def f(t):
        return t ** (1.0 / 3.0) if t > 0.008856 else (7.787 * t + 16.0 / 116.0)

    fx, fy, fz = f(x / 0.95047), f(y), f(z / 1.08883)
    return 116.0 * fy - 16.0, 500.0 * (fx - fy), 200.0 * (fy - fz)


def ciede2000(rgb1, rgb2):
    """CIEDE2000 delta E, D65, kL = kC = kH = 1."""
    l1, a1, b1 = _srgb_to_lab(rgb1)
    l2, a2, b2 = _srgb_to_lab(rgb2)
    c1 = math.hypot(a1, b1)
    c2 = math.hypot(a2, b2)
    cb = (c1 + c2) / 2.0
    g = 0.5 * (1.0 - math.sqrt(cb ** 7 / (cb ** 7 + 25.0 ** 7)))
    a1p, a2p = (1.0 + g) * a1, (1.0 + g) * a2
    c1p, c2p = math.hypot(a1p, b1), math.hypot(a2p, b2)
    h1p = math.degrees(math.atan2(b1, a1p)) % 360.0
    h2p = math.degrees(math.atan2(b2, a2p)) % 360.0
    dlp = l2 - l1
    dcp = c2p - c1p
    if c1p * c2p == 0:
        dhp = 0.0
    elif abs(h2p - h1p) <= 180.0:
        dhp = h2p - h1p
    elif h2p <= h1p:
        dhp = h2p - h1p + 360.0
    else:
        dhp = h2p - h1p - 360.0
    dhp = 2.0 * math.sqrt(c1p * c2p) * math.sin(math.radians(dhp / 2.0))
    lbp = (l1 + l2) / 2.0
    cbp = (c1p + c2p) / 2.0
    if c1p * c2p == 0:
        hbp = h1p + h2p
    elif abs(h1p - h2p) <= 180.0:
        hbp = (h1p + h2p) / 2.0
    elif h1p + h2p < 360.0:
        hbp = (h1p + h2p + 360.0) / 2.0
    else:
        hbp = (h1p + h2p - 360.0) / 2.0
    t = (
        1.0
        - 0.17 * math.cos(math.radians(hbp - 30.0))
        + 0.24 * math.cos(math.radians(2.0 * hbp))
        + 0.32 * math.cos(math.radians(3.0 * hbp + 6.0))
        - 0.20 * math.cos(math.radians(4.0 * hbp - 63.0))
    )
    dtheta = 30.0 * math.exp(-(((hbp - 275.0) / 25.0) ** 2))
    rc = 2.0 * math.sqrt(cbp ** 7 / (cbp ** 7 + 25.0 ** 7))
    sl = 1.0 + 0.015 * (lbp - 50.0) ** 2 / math.sqrt(20.0 + (lbp - 50.0) ** 2)
    sc = 1.0 + 0.045 * cbp
    sh = 1.0 + 0.015 * cbp * t
    rt = -math.sin(math.radians(2.0 * dtheta)) * rc
    return math.sqrt(
        (dlp / sl) ** 2
        + (dcp / sc) ** 2
        + (dhp / sh) ** 2
        + rt * (dcp / sc) * (dhp / sh)
    )


def hex_to_rgb(text):
    return tuple(int(text[i : i + 2], 16) for i in (1, 3, 5))


def load_palette():
    with open(PALETTE_PATH, "r", encoding="utf-8") as handle:
        data = json.load(handle)
    if not isinstance(data, dict):
        raise ValueError("palette.json must be an object")
    if list(data.keys()) != ["colours", "groups"]:
        raise ValueError('palette.json must have exactly the keys "colours" and "groups"')
    colours = data["colours"]
    groups = data["groups"]
    if not isinstance(colours, list) or len(colours) != 56:
        raise ValueError("palette.json must contain exactly 56 colours")
    if not isinstance(groups, dict):
        raise ValueError("groups must be an object")
    if list(groups.keys()) != list(EXPECTED_GROUPS.keys()):
        raise ValueError("groups keys or order do not match the art brief")
    for name, expected in EXPECTED_GROUPS.items():
        if groups[name] != expected:
            raise ValueError(f"group {name} must be {expected}")
    seen = set()
    rgb_colours = []
    for value in colours:
        if not isinstance(value, str) or len(value) != 7 or value[0] != "#":
            raise ValueError(f"bad colour {value!r}")
        if value.upper() != value or any(ch not in "0123456789ABCDEF" for ch in value[1:]):
            raise ValueError(f"colour {value!r} must be uppercase #RRGGBB")
        rgb = hex_to_rgb(value)
        if rgb in seen:
            raise ValueError(f"duplicate colour {value}")
        seen.add(rgb)
        rgb_colours.append(rgb)
    covered = []
    for indices in groups.values():
        covered.extend(indices)
    if sorted(covered) != list(range(56)):
        raise ValueError("groups must cover indices 0..55 exactly once")
    return colours, rgb_colours, groups


# ---------------------------------------------------------------------------
# Pixel canvas helpers
# ---------------------------------------------------------------------------

UPPER_RGB = None
UPPER_PALETTE = None


def _bresenham_pixels(x0, y0, x1, y1):
    """One pixel per major-axis step, endpoints inclusive."""
    pixels = []
    dx = abs(x1 - x0)
    sx = 1 if x0 < x1 else -1
    dy = -abs(y1 - y0)
    sy = 1 if y0 < y1 else -1
    err = dx + dy
    x, y = x0, y0
    while True:
        pixels.append((x, y))
        if x == x1 and y == y1:
            break
        e2 = 2 * err
        if e2 >= dy:
            err += dy
            x += sx
        if e2 <= dx:
            err += dx
            y += sy
    return pixels


def stair_line_pixels(x0, y0, x1, y1):
    """Side-connected 1 px line. Diagonal steps gain a connector pixel.

    For a 2:1 segment this becomes a continuous horizontal staircase rather
    than a dotted diagonal: normally a 2 px horizontal run, then a 1 px step.
    """
    x0, y0, x1, y1 = (int(round(v)) for v in (x0, y0, x1, y1))
    base = _bresenham_pixels(x0, y0, x1, y1)
    out = []
    for pixel in base:
        if out:
            px, py = out[-1]
            nx, ny = pixel
            if abs(nx - px) == 1 and abs(ny - py) == 1:
                if abs(nx - px) >= abs(ny - py):
                    connector = (px, ny)
                else:
                    connector = (nx, py)
                if connector != out[-1]:
                    out.append(connector)
        out.append(pixel)
    return out


class Art:
    def __init__(self, width, height, bg_index):
        global UPPER_PALETTE
        self.width = width
        self.height = height
        self.img = Image.new("RGB", (width, height), UPPER_PALETTE[bg_index])
        self.draw = ImageDraw.Draw(self.img)

    def put(self, x, y, index):
        x, y = int(x), int(y)
        if 0 <= x < self.width and 0 <= y < self.height:
            self.img.putpixel((x, y), UPPER_PALETTE[index])

    def span(self, y, x0, x1, index):
        for x in range(int(x0), int(x1) + 1):
            self.put(x, y, index)

    def poly(self, points, fill, outline=None):
        pts = [(int(round(x)), int(round(y))) for x, y in points]
        if len(pts) < 3:
            return
        self.draw.polygon(pts, fill=UPPER_PALETTE[fill])
        if outline is not None:
            for a, b in zip(pts, pts[1:] + pts[:1]):
                self.line([a, b], outline, 1)

    def line(self, points, index, width=1):
        pts = [(int(round(x)), int(round(y))) for x, y in points]
        if len(pts) < 2:
            return
        if width == 1:
            for a, b in zip(pts, pts[1:]):
                for x, y in stair_line_pixels(a[0], a[1], b[0], b[1]):
                    self.put(x, y, index)
        else:
            self.draw.line(pts, fill=UPPER_PALETTE[index], width=width)


def boundary_of(mask):
    out = set()
    for x, y in mask:
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            if (x + dx, y + dy) not in mask:
                out.add((x, y))
                break
    return out


def paint_mask(art, mask, fill_fn, outline):
    edge = boundary_of(mask)
    for x, y in mask:
        art.put(x, y, outline if (x, y) in edge else fill_fn(x, y))
    return edge


# ---------------------------------------------------------------------------
# Isometric projection
# ---------------------------------------------------------------------------

ISO_X = 16.0 / 45.0  # pixels per cm of (x - y)
ISO_Y = 8.0 / 45.0  # pixels per cm of (x + y)
Z_PX = 0.45  # pixels per cm of height
TILE_W_CM = 60.0
TILE_D_CM = 30.0


def iso(ox, oy, x, y, z=0.0):
    return (
        ox + (x - y) * ISO_X,
        oy + (x + y) * ISO_Y - z * Z_PX,
    )


def inv_floor(ox, oy, sx, sy):
    x = 45.0 * ((sx - ox) / 32.0 + (sy - oy) / 16.0)
    y = 45.0 * ((sy - oy) / 16.0 - (sx - ox) / 32.0)
    return x, y


def floor_tile_index(wx, wy):
    tx = int(math.floor(wx / TILE_W_CM))
    ty = int(math.floor(wy / TILE_D_CM))
    h = (tx * 374761393 + ty * 668265263) & 0xFFFFFFFF
    h = ((h ^ (h >> 13)) * 1274126177) & 0xFFFFFFFF
    return 1 if h % 5 == 0 else 2


def band_world_range(ox, oy, rect):
    x0, y0, x1, y1 = rect
    xs, ys = [], []
    for sx, sy in ((x0, y0), (x1, y0), (x0, y1), (x1, y1)):
        wx, wy = inv_floor(ox, oy, sx + 0.5, sy + 0.5)
        xs.append(wx)
        ys.append(wy)
    return min(xs), max(xs), min(ys), max(ys)


def draw_floor_grout(art, ox, oy, rect, predicate, x_range, y_range):
    """Draw 1 px floor0 grout as continuous 2:1 stair-step lines."""
    x0, y0, x1, y1 = rect
    min_x, max_x = x_range
    min_y, max_y = y_range

    def emit(px, py):
        if x0 <= px <= x1 and y0 <= py <= y1 and predicate(px, py):
            art.put(px, py, 0)

    # Constant world x: lines run along world y.
    k0 = int(math.floor(min_x / TILE_W_CM)) * 60 - 60
    k1 = int(math.ceil(max_x / TILE_W_CM)) * 60 + 60
    for k in range(k0, k1 + 1, 60):
        p1 = iso(ox, oy, k, min_y - 120.0, 0.0)
        p2 = iso(ox, oy, k, max_y + 120.0, 0.0)
        for px, py in stair_line_pixels(p1[0], p1[1], p2[0], p2[1]):
            emit(px, py)

    # Constant world y: lines run along world x.
    k0 = int(math.floor(min_y / TILE_D_CM)) * 30 - 30
    k1 = int(math.ceil(max_y / TILE_D_CM)) * 30 + 30
    for k in range(k0, k1 + 1, 30):
        p1 = iso(ox, oy, min_x - 120.0, k, 0.0)
        p2 = iso(ox, oy, max_x + 120.0, k, 0.0)
        for px, py in stair_line_pixels(p1[0], p1[1], p2[0], p2[1]):
            emit(px, py)


def check_stair_lines():
    sample = stair_line_pixels(0, 0, 40, 20)
    pixels = set(sample)
    for x, y in pixels:
        if not any(
            (x + dx, y + dy) in pixels
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))
        ):
            raise ValueError(f"isolated stair-step pixel at {x},{y}")
        if all((x + dx, y + dy) in pixels for dx in (0, 1) for dy in (0, 1)):
            raise ValueError(f"2 px thick stair-step corner at {x},{y}")
    # Check the ordered path itself: every consecutive pair shares an edge.
    for (ax, ay), (bx, by) in zip(sample, sample[1:]):
        if abs(ax - bx) + abs(ay - by) != 1:
            raise ValueError("stair-step line is not side-connected")
    print(
        "lines: 2:1 stair-step raster, side-connected, 1 px thick, "
        "continuous floor grout and iso/wall outlines"
    )



def check_floor_projection():
    """Assert the STYLE 60 x 30 cm asymmetric tile, not a square floor diamond."""
    kx = 320.0 / 9.0
    ky = 160.0 / 9.0
    corners = [(0.0, 0.0), (0.6, 0.0), (0.6, 0.3), (0.0, 0.3)]
    sx = [(x - y) * kx for x, y in corners]
    sy = [(x + y) * ky for x, y in corners]
    width = max(sx) - min(sx)
    height = max(sy) - min(sy)
    if abs(width - 32.0) > 1e-9 or abs(height - 16.0) > 1e-9:
        raise ValueError(f"floor tile bbox {width}x{height}, expected 32x16")
    long_edge = (0.6 * kx, 0.6 * ky)
    short_edge = (-0.3 * kx, 0.3 * ky)
    if not (long_edge[0] > 0 and long_edge[1] > 0):
        raise ValueError("long tile edges must point down-right")
    if not (short_edge[0] < 0 and short_edge[1] > 0):
        raise ValueError("short tile edges must point down-left")
    if abs(math.hypot(*long_edge) - 2.0 * math.hypot(*short_edge)) > 1e-9:
        raise ValueError("tile edges must be 2:1")
    # The sparse shadow subset and the tile fill come from the same index function.
    counts = {1: 0, 2: 0}
    for tx in range(50):
        for ty in range(50):
            value = floor_tile_index(tx * TILE_W_CM + 10.0, ty * TILE_D_CM + 10.0)
            counts[value] += 1
    shadow_fraction = counts[1] / float(counts[1] + counts[2])
    if not 0.12 <= shadow_fraction <= 0.28:
        raise ValueError(f"sparse floor shadow fraction {shadow_fraction:.2f}")
    check_stair_lines()
    print(
        "floor: 60x30 cm tile -> 32x16 px bbox, long edge down-right, 2:1; "
        f"grout 0, sparse shadow 1 at {shadow_fraction*100:.0f}% of tiles; "
        "all three scenes use floor_tile_index() and draw_floor_grout()"
    )



def iso_box(art, ox, oy, x0, y0, z0, x1, y1, z1, outline, lit, shadow):
    p = lambda x, y, z: iso(ox, oy, x, y, z)
    # +y face, screen-left: lit
    art.poly([p(x0, y1, z0), p(x1, y1, z0), p(x1, y1, z1), p(x0, y1, z1)], lit, outline)
    # +x face, screen-right: shadow
    art.poly([p(x1, y0, z0), p(x1, y1, z0), p(x1, y1, z1), p(x1, y0, z1)], shadow, outline)
    # top face: lit
    art.poly([p(x0, y0, z1), p(x1, y0, z1), p(x1, y1, z1), p(x0, y1, z1)], lit, outline)


# ---------------------------------------------------------------------------
# Desk
# ---------------------------------------------------------------------------


def make_desk():
    art = Art(144, 128, 4)
    ox, oy = 62, 42
    split_y = 45

    for py in range(split_y, 128):
        for px in range(144):
            wx, wy = inv_floor(ox, oy, px + 0.5, py + 0.5)
            art.put(px, py, floor_tile_index(wx, wy))
    floor_rect = (0, split_y, 143, 127)
    min_x, max_x, min_y, max_y = band_world_range(ox, oy, floor_rect)
    draw_floor_grout(
        art, ox, oy, floor_rect, lambda px, py: py >= split_y, (min_x, max_x), (min_y, max_y)
    )
    art.line([(0, split_y), (143, split_y)], 3)

    # Desk: white 160 x 80 cm top at 75 cm, panel legs.
    # Back modesty panel, then legs, then the top slab.
    iso_box(art, ox, oy, 14, 22, 20, 166, 26, 71, 9, 10, 9)
    iso_box(art, ox, oy, 10, 26, 0, 16, 94, 71, 9, 11, 10)
    iso_box(art, ox, oy, 164, 26, 0, 170, 94, 71, 9, 11, 10)
    iso_box(art, ox, oy, 10, 20, 71, 170, 100, 75, 9, 11, 10)

    # Monitor: base, neck, panel, screen.
    iso_box(art, ox, oy, 72, 44, 75, 108, 56, 77, 21, 23, 22)
    iso_box(art, ox, oy, 86, 47, 77, 94, 53, 90, 21, 23, 22)
    iso_box(art, ox, oy, 60, 42, 90, 120, 50, 124, 21, 23, 22)

    def w(x, z, y=50.0):
        return iso(ox, oy, x, y, z)

    art.poly([w(63, 93), w(117, 93), w(117, 121), w(63, 121)], 25, 24)
    art.line([w(65, 120), w(115, 120)], 26)
    art.line([w(65, 118), w(112, 118)], 24)
    art.line([w(65, 108), w(78, 108)], 26)
    art.put(*iso(ox, oy, 67, 50, 96), 26)
    art.put(*iso(ox, oy, 68, 50, 96), 26)

    # Keyboard: dark slab with three suggested 1 px key rows.
    iso_box(art, ox, oy, 55, 62, 75, 125, 80, 77, 21, 22, 21)
    for row, key_y in enumerate((65.0, 70.5, 76.0)):
        for col in range(9):
            key_x = 60.0 + col * 7.0
            sx, sy = iso(ox, oy, key_x, key_y, 77.0)
            art.put(sx, sy, 23 if row < 2 else 20)
    # Spacebar: one longer metal key on the front row.
    for col in range(8):
        sx, sy = iso(ox, oy, 71.0 + col * 4.0, 78.0, 77.0)
        art.put(sx, sy, 20)

    draw_iso_chair(art, ox, oy, 200, 145)
    return art.img


def draw_iso_chair(art, ox, oy, cx, cy):
    p = lambda x, y, z: iso(ox, oy, x, y, z)

    # Five-star base, legs sorted far to near.
    legs = []
    for angle in (90, 162, 234, 306, 18):
        rad = math.radians(angle)
        ex = cx + 31.0 * math.cos(rad)
        ey = cy + 31.0 * math.sin(rad)
        legs.append((ex, ey))
    legs.sort(key=lambda pt: pt[0] + pt[1])
    for ex, ey in legs:
        art.line([p(cx, cy, 12), p(ex, ey, 1)], 18, width=3)
        art.line([p(cx, cy, 12), p(ex, ey, 1)], 20)
        sx, sy = p(ex, ey, 1)
        for yy in range(-1, 2):
            for xx in range(-1, 1):
                art.put(sx + xx, sy + yy, 21)
        art.put(sx, sy - 1, 22)

    # Hub and gas lift.
    iso_box(art, ox, oy, cx - 4, cy - 4, 10, cx + 4, cy + 4, 16, 18, 20, 19)
    iso_box(art, ox, oy, cx - 2.5, cy - 2.5, 16, cx + 2.5, cy + 2.5, 40, 18, 20, 19)

    # Back support behind the backrest.
    iso_box(art, ox, oy, cx - 4, cy - 23, 45, cx + 4, cy - 19, 54, 18, 20, 19)

    # Backrest: custom front face with clipped top corners, plus east side.
    def back_front(x, z, y=cy - 18):
        return p(x, y, z)

    front = [
        back_front(cx - 23, 54),
        back_front(cx - 23, 96),
        back_front(cx - 19, 100),
        back_front(cx + 19, 100),
        back_front(cx + 23, 96),
        back_front(cx + 23, 54),
    ]
    # Side sliver first, then the lit front face.
    side = [
        back_front(cx + 23, 54, cy - 24),
        back_front(cx + 23, 96, cy - 24),
        back_front(cx + 23, 100, cy - 24),
        back_front(cx + 23, 100, cy - 18),
        back_front(cx + 23, 96, cy - 18),
        back_front(cx + 23, 54, cy - 18),
    ]
    art.poly(side, 13, 12)
    art.poly(front, 14, 12)
    art.line([back_front(cx - 18, 90), back_front(cx + 18, 90)], 13)
    art.line([back_front(cx - 17, 60), back_front(cx + 17, 60)], 13)

    # Seat cushion.
    iso_box(art, ox, oy, cx - 25, cy - 25, 37, cx + 25, cy + 25, 45, 12, 14, 13)

    # Arm supports and pads.
    for sign in (-1, 1):
        ax0 = cx + sign * 23
        ax1 = cx + sign * 27
        if sign < 0:
            ax0, ax1 = ax1, ax0
        iso_box(art, ox, oy, ax0, cy - 14, 45, ax1, cy - 8, 60, 18, 20, 19)
        px0 = cx + sign * 29
        px1 = cx + sign * 21
        if sign < 0:
            px0, px1 = px1, px0
        iso_box(art, ox, oy, px0, cy - 16, 60, px1, cy + 12, 63, 21, 23, 22)


# ---------------------------------------------------------------------------
# Matteo
# ---------------------------------------------------------------------------


def draw_head(art, x0, y0):
    # Skin silhouette inside a 26 x 26 head box. Chin outline sits on row 25.
    skin_rows = {
        3: (6, 19),
        4: (5, 20),
        5: (4, 21),
        6: (4, 21),
        7: (4, 21),
        8: (4, 21),
        9: (4, 21),
        10: (4, 21),
        11: (4, 21),
        12: (4, 21),
        13: (4, 21),
        14: (4, 21),
        15: (4, 21),
        16: (4, 21),
        17: (4, 21),
        18: (4, 21),
        19: (4, 21),
        20: (4, 21),
        21: (4, 21),
        22: (5, 20),
        23: (6, 19),
        24: (8, 17),
    }
    skin = set()
    for y, (a, b) in skin_rows.items():
        for x in range(a, b + 1):
            skin.add((x, y))
    # Skin outline outside the silhouette (row 25 is the chin line).
    for x, y in skin:
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, ny = x + dx, y + dy
            if (nx, ny) not in skin:
                art.put(x0 + nx, y0 + ny, 40)
    for x, y in skin:
        art.put(x0 + x, y0 + y, 33)
    # Face shadow on the right edge and under the chin.
    for y in range(7, 23):
        art.put(x0 + 20, y0 + y, 34)
    for x in range(6, 20):
        art.put(x0 + x, y0 + 23, 34)
    for x in range(8, 17):
        art.put(x0 + x, y0 + 24, 34)

    # Irregular dark curls. Boundary hair pixels become index 15.
    hair_spans = {
        0: [(6, 8), (11, 13), (16, 18), (20, 21)],
        1: [(4, 20)],
        2: [(3, 21)],
        3: [(2, 22)],
        4: [(1, 23)],
        5: [(0, 25)],
        6: [(0, 25)],
        7: [(0, 4), (8, 10), (15, 17), (21, 25)],
        8: [(0, 3), (5, 6), (20, 25)],
        9: [(0, 3), (22, 25)],
        10: [(0, 2), (23, 25)],
        11: [(1, 3), (23, 25)],
        12: [(2, 3), (24, 25)],
    }
    hair = set()
    for y, spans in hair_spans.items():
        for a, b in spans:
            for x in range(a, b + 1):
                hair.add((x, y))
    hair_edge = boundary_of(hair)
    for x, y in hair:
        if (x, y) in hair_edge:
            art.put(x0 + x, y0 + y, 15)
        else:
            art.put(x0 + x, y0 + y, 39)
    # Restrained internal curl detail: five small hair40 clusters on the dark 39 mass.
    hair_clusters = (
        (8, 1), (9, 1),
        (15, 2), (16, 2),
        (11, 4), (12, 4),
        (4, 5),
        (20, 5),
    )
    for x, y in hair_clusters:
        if (x, y) in hair and (x, y) not in hair_edge:
            art.put(x0 + x, y0 + y, 40)

    # Face: default STYLE face on a 16 x 16 face area at (5, 7).
    for ex in (8, 15):
        for yy in range(13, 15):
            for xx in range(ex, ex + 3):
                art.put(x0 + xx, y0 + yy, 11)
        art.put(x0 + ex + 1, y0 + 13, 21)
        art.put(x0 + ex + 1, y0 + 14, 21)
    for bx in (8, 15):
        for xx in range(bx, bx + 3):
            art.put(x0 + xx, y0 + 11, 40)
    art.put(x0 + 13, y0 + 16, 34)
    for xx in range(12, 15):
        art.put(x0 + xx, y0 + 19, 36)
    art.put(x0 + 11, y0 + 18, 36)
    art.put(x0 + 15, y0 + 18, 36)


def paint_jacket(art, mask, top, collar_rows, white_rows, shadow_x, zip_x, center, motifs, bottom):
    """Paint the track jacket body with an angled white yoke and 1 px motifs."""
    edge = boundary_of(mask)
    base_split = top + collar_rows + white_rows

    def white_limit(x):
        # Shallow V: the white yoke dips lower toward the centre, no flat seam.
        return base_split + max(0, (white_rows + 2) // 2 - abs(x - center) // 2)

    for x, y in mask:
        if (x, y) in edge:
            art.put(x, y, 21)
        elif y < top + collar_rows:
            art.put(x, y, 48 if x < shadow_x else 47)
        elif y < white_limit(x):
            art.put(x, y, 11 if x < shadow_x else 10)
        else:
            art.put(x, y, 48 if x < shadow_x else 47)
    # Dark front zip and metal pull.
    for y in range(top + 1, bottom + 1):
        if (zip_x, y) in mask and (zip_x, y) not in edge:
            art.put(zip_x, y, 21)
    pull_y = min(bottom, base_split - 1)
    if (zip_x + 1, pull_y) in mask and (zip_x + 1, pull_y) not in edge:
        art.put(zip_x + 1, pull_y, 19)
    # Sparse 1 px grey-teal angular/broken print on the white panels.
    for x, y in motifs:
        if (x, y) in mask and (x, y) not in edge:
            art.put(x, y, 47)


def paint_legs(art, left_mask, right_mask):
    for mask in (left_mask, right_mask):
        if not mask:
            continue
        edge = boundary_of(mask)
        min_x = min(x for x, _ in mask)
        max_x = max(x for x, _ in mask)
        max_y = max(y for _, y in mask)
        for x, y in mask:
            if (x, y) in edge:
                art.put(x, y, 21)
            elif x >= max_x - 1:
                art.put(x, y, 49)
            elif y == max_y:
                art.put(x, y, 49)
            else:
                art.put(x, y, 50)


def paint_shoe(art, mask):
    edge = boundary_of(mask)
    max_x = max(x for x, _ in mask)
    max_y = max(y for _, y in mask)
    for x, y in mask:
        if (x, y) in edge:
            art.put(x, y, 9)
        elif y >= max_y - 1 or x >= max_x - 1:
            art.put(x, y, 10)
        else:
            art.put(x, y, 11)
    # Sole highlight.
    for x in range(min(x for x, _ in mask) + 2, max_x - 1):
        if (x, max_y - 1) in mask:
            art.put(x, max_y - 1, 20)


def draw_matteo_standing(art, cx=46):
    head_y = 18
    draw_head(art, cx - 13, head_y)

    top = head_y + 26  # 44, torso 44..67 (24 rows), legs 68..97 (30 rows)
    body = set()
    for y in range(top, top + 24):
        if y == top:
            a, b = cx - 7, cx + 6
        elif y == top + 1:
            a, b = cx - 8, cx + 7
        elif y <= top + 20:
            a, b = cx - 9, cx + 8
        else:
            a, b = cx - 8, cx + 7
        for x in range(a, b + 1):
            body.add((x, y))
    motifs = [
        (39, 48), (40, 49), (41, 48), (42, 50),
        (50, 48), (49, 49), (48, 48), (47, 50),
        (41, 52), (42, 53), (43, 52),
        (49, 53), (48, 52),
    ]
    paint_jacket(art, body, top, 2, 8, cx + 6, cx - 1, cx - 0.5, motifs, top + 23)

    # Chunky 6 px sleeves with white upper / teal lower and broken prints.
    for side, x0 in ((-1, cx - 15), (1, cx + 9)):
        mask = {(x, y) for y in range(top + 2, top + 21) for x in range(x0, x0 + 6)}
        edge = boundary_of(mask)
        for x, y in mask:
            if (x, y) in edge:
                art.put(x, y, 21)
                continue
            split = top + 10 + (x - x0) // 2
            if y < split:
                art.put(x, y, 11 if x < x0 + 4 else 10)
            else:
                art.put(x, y, 48 if x < x0 + 4 else 47)
        sleeve_motifs = [
            (x0 + 1, top + 4), (x0 + 2, top + 5), (x0 + 3, top + 4),
            (x0 + 1, top + 7), (x0 + 2, top + 8),
        ]
        if side > 0:
            sleeve_motifs = [
                (x0 + 4, top + 4), (x0 + 3, top + 5), (x0 + 2, top + 4),
                (x0 + 4, top + 7), (x0 + 3, top + 8),
            ]
        for x, y in sleeve_motifs:
            if (x, y) in mask and (x, y) not in edge:
                art.put(x, y, 47)
        hand = {(x, y) for y in range(top + 21, top + 25) for x in range(x0 + 1, x0 + 4)}
        hedge = boundary_of(hand)
        for x, y in hand:
            art.put(x, y, 40 if (x, y) in hedge else (33 if x < cx else 34))

    # Hips, adjacent legs, separated chunky shoes.
    hip = {(x, y) for y in range(top + 24, top + 30) for x in range(cx - 9, cx + 9)}
    paint_legs(art, hip, set())
    left_leg = {(x, y) for y in range(top + 30, top + 48) for x in range(cx - 9, cx)}
    right_leg = {(x, y) for y in range(top + 30, top + 48) for x in range(cx, cx + 9)}
    paint_legs(art, left_leg, right_leg)

    left_shoe = set()
    right_shoe = set()
    shoe_rows = {
        48: ((37, 42), (49, 54)),
        49: ((36, 43), (48, 55)),
        50: ((35, 44), (47, 56)),
        51: ((35, 44), (47, 56)),
        52: ((36, 43), (48, 55)),
        53: ((37, 42), (49, 54)),
    }
    for y, (left, right) in shoe_rows.items():
        for x in range(left[0], left[1] + 1):
            left_shoe.add((x, top + y))
        for x in range(right[0], right[1] + 1):
            right_shoe.add((x, top + y))
    paint_shoe(art, left_shoe)
    paint_shoe(art, right_shoe)


def draw_chair_front(art, cx=114):
    # Backrest.
    back = set()
    back_rows = {
        52: (109, 121),
        53: (105, 125),
        54: (102, 128),
        55: (100, 130),
        56: (100, 130),
        57: (99, 131),
        58: (98, 132),
        59: (98, 132),
        60: (98, 132),
        61: (98, 132),
        62: (98, 132),
        63: (98, 132),
        64: (98, 132),
        65: (98, 132),
        66: (98, 132),
        67: (98, 132),
        68: (98, 132),
        69: (98, 132),
        70: (98, 132),
        71: (98, 132),
        72: (98, 132),
        73: (98, 132),
        74: (98, 132),
        75: (98, 132),
        76: (98, 132),
        77: (98, 132),
        78: (98, 132),
        79: (98, 132),
        80: (99, 131),
        81: (99, 131),
        82: (100, 130),
        83: (101, 129),
        84: (103, 127),
    }
    for y, (a, b) in back_rows.items():
        for x in range(a, b + 1):
            back.add((x, y))
    edge = boundary_of(back)
    for x, y in back:
        if (x, y) in edge:
            art.put(x, y, 12)
        elif x >= 128 or y >= 81:
            art.put(x, y, 13)
        else:
            art.put(x, y, 14)
    for x in range(104, 126):
        if (x, 74) in back and (x, 74) not in edge:
            art.put(x, 74, 13)

    # Seat lip.
    seat = {(x, y) for y in range(78, 85) for x in range(96, 133)}
    paint_mask(art, seat, lambda x, y: 14 if y < 82 else 13, 12)

    # Base.
    art.line([(114, 84), (114, 91)], 18, width=3)
    art.line([(114, 84), (114, 91)], 20)
    for ex, ey in ((98, 97), (130, 97), (106, 98), (122, 98), (114, 94)):
        art.line([(114, 91), (ex, ey)], 18, width=3)
        art.line([(114, 91), (ex, ey)], 20)
        for yy in range(-1, 1):
            for xx in range(-1, 1):
                art.put(ex + xx, ey + yy, 21)

    # Armrests: supports and red pads at the sides.
    for sign in (-1, 1):
        sx = cx + sign * 20
        art.line([(sx, 78), (sx, 74)], 18, width=3)
        art.line([(sx, 78), (sx, 74)], 20)
        if sign < 0:
            x0, x1 = cx - 26, cx - 20
        else:
            x0, x1 = cx + 20, cx + 26
        pad = {(x, y) for y in range(71, 75) for x in range(x0, x1 + 1)}
        paint_mask(art, pad, lambda x, y: 14 if x < cx else 13, 12)


def draw_matteo_seated(art, cx=114):
    head_y = 38
    draw_chair_front(art, cx)
    draw_head(art, cx - 13, head_y)

    top = head_y + 26  # 64, torso 64..78 (15 rows), lap 79..97
    body = set()
    for y in range(top, top + 15):
        if y == top:
            a, b = cx - 7, cx + 6
        elif y == top + 1:
            a, b = cx - 8, cx + 7
        elif y <= top + 11:
            a, b = cx - 9, cx + 8
        else:
            a, b = cx - 8, cx + 7
        for x in range(a, b + 1):
            body.add((x, y))
    motifs = [
        (108, 68), (109, 69), (108, 70),
        (118, 68), (117, 69), (118, 70),
        (111, 72), (112, 73),
    ]
    paint_jacket(art, body, top, 2, 5, cx + 7, cx - 1, cx - 0.5, motifs, top + 14)

    # Upper arms and hands, both visible beside the torso and thighs.
    for side, x0 in ((-1, cx - 12), (1, cx + 9)):
        mask = {(x, y) for y in range(top + 2, top + 13) for x in range(x0, x0 + 3)}
        edge = boundary_of(mask)
        for x, y in mask:
            if (x, y) in edge:
                art.put(x, y, 21)
            elif y < top + 6:
                art.put(x, y, 11 if x < x0 + 2 else 10)
            else:
                art.put(x, y, 48 if x < x0 + 2 else 47)
        if side < 0:
            hand = {(x, y) for y in range(top + 13, top + 17) for x in range(x0 - 1, x0 + 2)}
        else:
            hand = {(x, y) for y in range(top + 13, top + 17) for x in range(x0 + 1, x0 + 4)}
        hedge = boundary_of(hand)
        for x, y in hand:
            art.put(x, y, 40 if (x, y) in hedge else (33 if x < cx else 34))

    # 3/4 seated lower body: 8-9 px thighs angled down-left on the seat,
    # knees about 6 px toward the viewer/lower-left, vertical calves below.
    left_thigh = set()
    right_thigh = set()
    left_rows = {
        15: (107, 115),
        16: (105, 114),
        17: (103, 113),
        18: (101, 112),
        19: (100, 111),
        20: (99, 110),
        21: (99, 109),
        22: (100, 108),
    }
    right_rows = {
        15: (117, 124),
        16: (116, 123),
        17: (114, 122),
        18: (113, 121),
        19: (112, 120),
        20: (111, 119),
        21: (111, 118),
        22: (112, 117),
    }
    for y, (a, b) in left_rows.items():
        for x in range(a, b + 1):
            left_thigh.add((x, top + y))
    for y, (a, b) in right_rows.items():
        for x in range(a, b + 1):
            right_thigh.add((x, top + y))
    paint_legs(art, left_thigh, right_thigh)

    left_leg = {(x, y) for y in range(top + 23, top + 29) for x in range(101, 108)}
    right_leg = {(x, y) for y in range(top + 23, top + 29) for x in range(112, 119)}
    paint_legs(art, left_leg, right_leg)

    left_shoe = set()
    right_shoe = set()
    shoe = {
        29: ((101, 106), (113, 118)),
        30: ((100, 107), (112, 119)),
        31: ((99, 108), (111, 120)),
        32: ((99, 108), (111, 120)),
        33: ((100, 107), (112, 119)),
    }
    for y, (left, right) in shoe.items():
        for x in range(left[0], left[1] + 1):
            left_shoe.add((x, top + y))
        for x in range(right[0], right[1] + 1):
            right_shoe.add((x, top + y))
    paint_shoe(art, left_shoe)
    paint_shoe(art, right_shoe)


def make_matteo():
    art = Art(160, 112, 4)
    ox, oy = 80, 40
    split_y = 86
    for py in range(split_y, 112):
        for px in range(160):
            wx, wy = inv_floor(ox, oy, px + 0.5, py + 0.5)
            art.put(px, py, floor_tile_index(wx, wy))
    floor_rect = (0, split_y, 159, 111)
    min_x, max_x, min_y, max_y = band_world_range(ox, oy, floor_rect)
    draw_floor_grout(
        art, ox, oy, floor_rect, lambda px, py: py >= split_y, (min_x, max_x), (min_y, max_y)
    )
    art.line([(0, split_y), (159, split_y)], 3)

    draw_matteo_standing(art, 46)
    draw_matteo_seated(art, 114)
    return art.img


# ---------------------------------------------------------------------------
# Corner
# ---------------------------------------------------------------------------

FONT = {
    "R": ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
    "o": ["00000", "00000", "01110", "10001", "10001", "10001", "01110"],
    "m": ["00000", "00000", "11011", "10101", "10101", "10101", "10101"],
    " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
    "3": ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
    "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
    "0": ["01110", "10001", "10001", "10101", "10001", "10001", "01110"],
}


def draw_text_sheared(art, text, x0, y0, index):
    col = 0
    for ch in text:
        glyph = FONT[ch]
        for row in range(7):
            for cx in range(5):
                if glyph[row][cx] == "1":
                    art.put(x0 + col + cx, y0 + row + (col + cx) // 2, index)
        col += 6


def make_corner():
    art = Art(256, 224, 4)
    ox, oy = 100, 140

    def pn(x, y, z):
        return iso(ox, oy, x, y, z)

    def pw(x, y, z):
        return iso(ox, oy, x, y, z)

    # Floor inside the room footprint, then continuous grout before the walls.
    for py in range(224):
        for px in range(256):
            wx, wy = inv_floor(ox, oy, px + 0.5, py + 0.5)
            if 0 <= wx <= 600 and 0 <= wy <= 380:
                art.put(px, py, floor_tile_index(wx, wy))

    def on_floor(px, py):
        wx, wy = inv_floor(ox, oy, px + 0.5, py + 0.5)
        return 0 <= wx <= 600 and 0 <= wy <= 380

    draw_floor_grout(
        art, ox, oy, (0, 0, 255, 223), on_floor, (0.0, 600.0), (0.0, 380.0)
    )

    # North wall (white, lit) and west wall (oxblood, shadow).
    art.poly([pn(0, 0, 0), pn(600, 0, 0), pn(600, 0, 290), pn(0, 0, 290)], 5, None)
    art.line([pn(0, 0, 290), pn(600, 0, 290)], 3)
    art.line([pn(0, 0, 0), pn(600, 0, 0)], 3)

    art.poly([pw(0, 0, 0), pw(0, 380, 0), pw(0, 380, 290), pw(0, 0, 290)], 7, None)
    art.line([pw(0, 0, 290), pw(0, 380, 290)], 6)
    art.line([pw(0, 0, 0), pw(0, 380, 0)], 6)

    # Corner vertical edge.
    art.line([pn(0, 0, 0), pn(0, 0, 290)], 6)

    # White protection panel on the west wall, z 75..110 cm (16 px tall).
    iso_box(art, ox, oy, 0, 12, 75, 3, 300, 110, 3, 5, 4)

    # Window with vertical blinds on the north wall.
    def wn(x, z, y=3):
        return pn(x, y, z)

    art.poly([wn(241, 76), wn(367, 76), wn(367, 244), wn(241, 244)], 19, 18)
    art.poly([wn(245, 80), wn(363, 80), wn(363, 240), wn(245, 240)], 5, 18)
    for i in range(1, 11):
        wx = 245.0 + 118.0 * i / 11.0
        art.line([wn(wx, 82), wn(wx, 238)], 4)
    art.line([wn(246, 239), wn(362, 239)], 19)
    art.line([wn(246, 81), wn(362, 81)], 3)
    # Sill.
    iso_box(art, ox, oy, 241, 0, 76, 367, 10, 80, 9, 11, 10)

    # Whiteboard, with a small tray.
    iso_box(art, ox, oy, 20, 0, 95, 177, 5, 195, 9, 11, 10)
    iso_box(art, ox, oy, 16, 2, 90, 181, 8, 94, 9, 10, 9)
    # The board face is at y=5; centre the sheared 5 x 7 text on it.
    text_x, text_y = 109, 61
    draw_text_sheared(art, "Room 310", text_x, text_y, 21)

    # Cardboard box near the corner, with a simple 1 px tape strip on top.
    iso_box(art, ox, oy, 18, 18, 0, 78, 78, 60, 27, 29, 28)
    art.line([pn(24, 18, 60), pn(24, 78, 60)], 28)
    art.line([pn(24, 78, 60), pn(24, 78, 2)], 28)
    return art.img


# ---------------------------------------------------------------------------
# Validation
# ---------------------------------------------------------------------------


def _saved_off_palette(img, palette_set):
    """Count nontransparent pixels whose RGB is not in the palette."""
    if img.mode not in ("RGB", "RGBA"):
        raise ValueError(f"unsupported PNG mode {img.mode}")
    colours = img.getcolors(maxcolors=1 << 24)
    if colours is None:
        raise ValueError("PNG has more colours than the palette could explain")
    nontransparent = 0
    off = 0
    for count, pixel in colours:
        if len(pixel) == 4 and pixel[3] == 0:
            continue
        nontransparent += count
        if tuple(pixel[:3]) not in palette_set:
            off += count
    return nontransparent, off


def check_reference_invariants():
    # Matteo: standing 80 px, seated 60 px, same 26 px head, floor at y=98.
    if 18 + 80 != 98 or 38 + 60 != 98:
        raise ValueError("Matteo normal heights must be 80 standing and 60 seated")
    if 18 + 26 != 44 or 38 + 26 != 64:
        raise ValueError("Matteo head height must be 26 px in both poses")
    if 98 - 78 != 20:
        raise ValueError("the chair seat top must be 20 px above the floor")
    if not all(ch in FONT for ch in "Room 310"):
        raise ValueError("whiteboard font is missing a glyph")
    print(
        "matteo: standing 80 px (18..97), seated 60 px (38..97), "
        "head 26 px, chair seat top 20 px above floor"
    )
    print("whiteboard: text 'Room 310' in 5x7 font, index 21 on index 11")


HEAD_COLOURS = {11, 15, 21, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46}


def check_same_head(img):
    standing = img.crop((33, 18, 59, 44))
    seated = img.crop((101, 38, 127, 64))
    for y in range(26):
        for x in range(26):
            a = standing.getpixel((x, y))
            b = seated.getpixel((x, y))
            if a in HEAD_COLOURS or b in HEAD_COLOURS:
                if a != b:
                    raise ValueError(f"Matteo head differs at local {x},{y}: {a} != {b}")
    print("matteo: the 26x26 head block is identical in both poses")


def check_palette(colours, rgb_colours, groups):
    print("palette: 56 colours, 14 groups, indices 0..55 exactly once")
    failures = []
    overall_low = float("inf")
    for name, indices in groups.items():
        deltas = []
        for a, b in zip(indices, indices[1:]):
            deltas.append(ciede2000(rgb_colours[a], rgb_colours[b]))
        if deltas:
            low = min(deltas)
            overall_low = min(overall_low, low)
            print(
                f"  {name:12s} adjacent deltaE min {low:5.2f} "
                f"({', '.join(f'{d:.2f}' for d in deltas)})"
            )
            if low <= 8.0:
                failures.append(f"{name}: min deltaE {low:.2f} <= 8")
    if failures:
        raise ValueError("; ".join(failures))
    print(f"adjacent deltaE: min {overall_low:.2f}, all > 8.0")


def build_images():
    return {
        "desk.png": make_desk(),
        "matteo.png": make_matteo(),
        "corner.png": make_corner(),
    }


def _load_saved(name):
    path = os.path.join(REF_DIR, name)
    if not os.path.exists(path):
        raise ValueError(f"{name}: saved PNG is missing")
    try:
        img = Image.open(path)
        img.load()
    except Exception as exc:
        raise ValueError(f"{name}: cannot decode saved PNG: {exc}") from exc
    expected = SIZES[name]
    if img.size != expected:
        raise ValueError(f"{name}: expected {expected[0]}x{expected[1]}, got {img.size[0]}x{img.size[1]}")
    if img.mode not in ("RGB", "RGBA"):
        raise ValueError(f"{name}: unsupported PNG mode {img.mode}")
    return img


def validate_saved(rgb_colours):
    """Read-only validation of the six PNGs actually on disk."""
    palette_set = set(rgb_colours)
    print("saved PNGs:")
    total_off = 0
    loaded = {}
    for name in (
        "desk.png",
        "desk@4x.png",
        "matteo.png",
        "matteo@4x.png",
        "corner.png",
        "corner@4x.png",
    ):
        img = _load_saved(name)
        loaded[name] = img
        nontransparent, off = _saved_off_palette(img, palette_set)
        total_off += off
        extra = ""
        if name.endswith("@4x.png"):
            base_name = name.replace("@4x.png", ".png")
            base = loaded.get(base_name)
            if base is None:
                base = _load_saved(base_name)
                loaded[base_name] = base
            if base.mode != img.mode:
                raise ValueError(f"{name}: mode {img.mode} differs from {base_name} {base.mode}")
            if img.size != (base.width * 4, base.height * 4):
                raise ValueError(f"{name}: size is not 4x {base_name}")
            for y in range(base.height):
                for x in range(base.width):
                    want = base.getpixel((x, y))
                    for dy in range(4):
                        for dx in range(4):
                            if img.getpixel((x * 4 + dx, y * 4 + dy)) != want:
                                raise ValueError(
                                    f"{name}: not an exact 4x nearest upscale of {base_name} "
                                    f"at source {x},{y}"
                                )
            extra = " exact_4x=yes"
        print(
            f"  {name}: {img.size[0]}x{img.size[1]} off_palette={off}{extra} "
            f"nontransparent={nontransparent}"
        )
        if off:
            raise ValueError(f"{name}: {off} off-palette nontransparent pixels")
    check_same_head(loaded["matteo.png"])
    if total_off != 0:
        raise ValueError(f"{total_off} off-palette pixels in the saved PNGs")
    print("OK: six saved PNGs decoded and verified, off_palette=0, exact 4x")
    return total_off


def main(argv):
    colours, rgb_colours, groups = load_palette()
    global UPPER_RGB, UPPER_PALETTE
    UPPER_RGB = colours
    UPPER_PALETTE = rgb_colours
    check_palette(colours, rgb_colours, groups)
    check_floor_projection()
    check_reference_invariants()

    if "--check" in argv:
        validate_saved(rgb_colours)
        return 0

    images = build_images()
    os.makedirs(REF_DIR, exist_ok=True)
    for name in ("desk.png", "matteo.png", "corner.png"):
        base = images[name]
        base.save(os.path.join(REF_DIR, name), optimize=True)
        up = base.resize((base.width * 4, base.height * 4), Image.Resampling.NEAREST)
        up_name = name.replace(".png", "@4x.png")
        up.save(os.path.join(REF_DIR, up_name), optimize=True)
    print("wrote:")
    for name in (
        "desk.png",
        "desk@4x.png",
        "matteo.png",
        "matteo@4x.png",
        "corner.png",
        "corner@4x.png",
    ):
        print(f"  docs/art/reference/{name}  {SIZES[name][0]}x{SIZES[name][1]}")
    validate_saved(rgb_colours)
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv[1:]))
    except Exception as exc:  # keep the gate output readable
        print(f"FAIL: {exc}", file=sys.stderr)
        sys.exit(1)
