"""Room 310 close-up, Habbo-like pixel art. Post half (system python3, PIL + numpy).

Reads the ID passes written by scene.py and paints the art-pixel image:
palette tones per material code, 1 px outlines a shade darker than the object
(drawn on the nearer side of every silhouette), pixel decals (faces, screen
code, whiteboard ink, keys), see-through heads behind monitors, then x3
nearest-neighbour upscale.

Run: python3 post.py <passdir> <out.png>
"""
import json
import sys

import numpy as np
from PIL import Image

PASS, OUTPNG = sys.argv[1], sys.argv[2]
meta = json.load(open(f'{PASS}/meta.json'))
W, H = meta['W'], meta['H']
groups = meta['group_order']
parts = meta['parts']
BG = (200, 203, 195)


def hexrgb(h):
    return (int(h[1:3], 16), int(h[3:5], 16), int(h[5:7], 16))


TONES = np.zeros((len(groups) * 3 + 1, 3), np.uint8)
OUTL = np.zeros((len(groups) * 3 + 1, 3), np.uint8)
for gi, g in enumerate(groups):
    cols = meta['groups'][g]
    for t in range(3):
        TONES[gi * 3 + t + 1] = hexrgb(cols[t])
        OUTL[gi * 3 + t + 1] = hexrgb(cols[3])

flag = lambda name: np.array([False] + [bool(p.get(name)) for p in parts])
NOOUT, OCC, HEAD = flag('nooutline'), flag('occluder'), flag('head')
GI = {g: i for i, g in enumerate(groups)}
depth_span = meta['depth_range'][1] - meta['depth_range'][0]


def load(prefix):
    a = np.asarray(Image.open(f'{PASS}/{prefix}part.png').convert('RGBA')).astype(np.int32)
    c = np.asarray(Image.open(f'{PASS}/{prefix}code.png').convert('RGBA')).astype(np.int32)
    d = np.asarray(Image.open(f'{PASS}/{prefix}depth.png'))
    d = d.astype(np.float64)
    if d.ndim == 3:
        d = d[..., 0]
    d /= 65535.0
    part = np.where(a[..., 3] > 127, a[..., 0] + 256 * a[..., 1], 0)
    code = np.where(c[..., 3] > 127, c[..., 0] + 256 * c[..., 1], 0)
    bad = (part > len(parts)) | (code > len(groups) * 3)
    if bad.any():
        print(prefix, 'bad ids', int(bad.sum()))
        part[bad] = 0
        code[bad] = 0
    return part, code, d


def paint(part, code, depth):
    img = TONES[code].copy()
    fg = part > 0
    # Matteo's jacket pattern: sparse dark / blue marks on the white panels
    yy, xx = np.mgrid[0:H, 0:W]
    white = (code - 1) // 3 == GI['m-white']
    white &= code > 0
    hsh = (xx * 73856093 ^ yy * 19349663) % 97
    img[white & (hsh < 9)] = hexrgb('#3E5C88')
    img[white & (hsh >= 9) & (hsh < 15)] = hexrgb('#2A2E33')
    img[white & (hsh >= 15) & (hsh < 19)] = hexrgb('#7A9395')
    # outlines on the near side of silhouettes
    eps = 2.0 / depth_span
    out = np.zeros((H, W), bool)
    for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
        qp = np.zeros_like(part)
        qd = np.full_like(depth, 2.0)
        ys = slice(max(0, dy), H + min(0, dy))
        yd = slice(max(0, -dy), H + min(0, -dy))
        xs = slice(max(0, dx), W + min(0, dx))
        xd = slice(max(0, -dx), W + min(0, -dx))
        qp[yd, xd] = part[ys, xs]
        qd[yd, xd] = depth[ys, xs]
        edge = fg & ((qp == 0) | ((qp != part) & (qd > depth + eps)))
        out |= edge
    out &= ~NOOUT[part]
    img[out] = OUTL[code[out]]
    # decals
    for d in meta['decals']:
        col = hexrgb(d['color'])
        if d['kind'] == 'line':
            (u0, v0, d0), (u1, v1, d1) = d['a'], d['b']
            x0, y0, x1, y1 = int(np.floor(u0)), int(np.floor(v0)), int(np.floor(u1)), int(np.floor(v1))
            n = max(abs(x1 - x0), abs(y1 - y0), 1)
            for i in range(n + 1):
                t = i / n
                x = int(round(x0 + (x1 - x0) * t))
                y = int(round(y0 + (y1 - y0) * t))
                dz = d0 + (d1 - d0) * t
                if 0 <= x < W and 0 <= y < H and part[y, x] == d['part'] and not out[y, x] \
                        and abs(depth[y, x] - dz) * depth_span < 4:
                    img[y, x] = col
        else:
            u, v, dz = d['a']
            x, y = int(np.floor(u)), int(np.floor(v))
            if not (0 <= x < W and 0 <= y < H):
                continue
            if part[y, x] != d['part'] or abs(depth[y, x] - dz) * depth_span > 6:
                continue
            st = d['stamp']
            offs = {
                'eye': [(0, 0), (0, 1)],
                'brow': [(0, 0), (1, 0)] if (x % 2) else [(-1, 0), (0, 0)],
                'mouth': [(0, 0), (1, 0)],
                'blush': [(0, 0)],
                'dot': [(0, 0)],
                'lens': [(-1, -1), (0, -1), (1, -1), (2, -1), (-1, 0), (2, 0), (-1, 1), (2, 1), (-1, 2), (0, 2), (1, 2), (2, 2)],
                'lens-round': [(0, -1), (1, -1), (-1, 0), (2, 0), (-1, 1), (2, 1), (0, 2), (1, 2)],
            }[st]
            for ox, oy in offs:
                xx2, yy2 = x + ox, y + oy
                if 0 <= xx2 < W and 0 <= yy2 < H and part[yy2, xx2] == d['part']:
                    img[yy2, xx2] = col
    return img, fg


part, code, depth = load('')
img, fg = paint(part, code, depth)
ppart, pcode, pdepth = load('p')
pimg, pfg = paint(ppart, pcode, pdepth)
# heads behind monitors: draw them see-through over the monitor
see = OCC[part] & HEAD[ppart] & (pdepth > depth + 1.0 / depth_span)
img[see] = ((img[see].astype(np.int32) + pimg[see].astype(np.int32)) // 2).astype(np.uint8)
print('see-through px', int(see.sum()))

final = np.empty((H, W, 3), np.uint8)
final[:] = BG
final[fg] = img[fg]
big = np.repeat(np.repeat(final, 3, axis=0), 3, axis=1)[:800, :1280]
Image.fromarray(big).save(OUTPNG)
Image.fromarray(final).save(f'{PASS}/art-1x.png')
print('wrote', OUTPNG)
