"""Room 310 full room, Habbo-like pixel art. Post half (system python3, PIL + numpy).

Reads the passes written by full_scene.py and paints the art-pixel image:
palette tones per material code, fabric patterns, 1 px outlines on the near
side of silhouettes, decals (code, ink, lights), faces as pixel stamps at the
projected anchors (eyes with a white and a pupil looking where the person
faces, brows, nose shade, smile, glasses), see-through heads behind
monitors, floating name tags.

Run: python3 full_post.py <passdir>   -> <passdir>/art.png (1 art px = 1 px)
"""
import json
import sys

import numpy as np
from PIL import Image

BG = (200, 203, 195)

FONT = {
    'A': ['.#.', '#.#', '###', '#.#', '#.#'], 'C': ['.##', '#..', '#..', '#..', '.##'],
    'E': ['###', '#..', '##.', '#..', '###'], 'G': ['.##', '#..', '#.#', '#.#', '.##'],
    'I': ['###', '.#.', '.#.', '.#.', '###'], 'J': ['..#', '..#', '..#', '#.#', '.#.'],
    'L': ['#..', '#..', '#..', '#..', '###'], 'M': ['#...#', '##.##', '#.#.#', '#...#', '#...#'],
    'P': ['##.', '#.#', '##.', '#..', '#..'], 'R': ['##.', '#.#', '##.', '#.#', '#.#'],
    'S': ['.##', '#..', '.#.', '..#', '##.'], 'T': ['###', '.#.', '.#.', '.#.', '.#.'],
    'U': ['#.#', '#.#', '#.#', '#.#', '###'], ' ': ['..', '..', '..', '..', '..'],
}


def hexrgb(h):
    return (int(h[1:3], 16), int(h[3:5], 16), int(h[5:7], 16))


def text_width(t):
    return sum(len(FONT[c][0]) + 1 for c in t.upper()) - 1


def draw_text(img, x, y, t, col):
    H, W = img.shape[:2]
    for c in t.upper():
        g = FONT[c]
        for r, row in enumerate(g):
            for k, ch in enumerate(row):
                if ch == '#' and 0 <= y + r < H and 0 <= x + k < W:
                    img[y + r, x + k] = col
        x += len(g[0]) + 1


def run(PASS):
    meta = json.load(open(f'{PASS}/meta.json'))
    W, H = meta['W'], meta['H']
    groups = meta['group_order']
    parts = meta['parts']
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
    span = meta['depth_range'][1] - meta['depth_range'][0]

    def load(prefix):
        a = np.asarray(Image.open(f'{PASS}/{prefix}part.png').convert('RGBA')).astype(np.int32)
        c = np.asarray(Image.open(f'{PASS}/{prefix}code.png').convert('RGBA')).astype(np.int32)
        d = np.asarray(Image.open(f'{PASS}/{prefix}depth.png')).astype(np.float64)
        if d.ndim == 3:
            d = d[..., 0]
        d /= 65535.0
        part = np.where(a[..., 3] > 127, a[..., 0] + 256 * a[..., 1], 0)
        code = np.where(c[..., 3] > 127, c[..., 0] + 256 * c[..., 1], 0)
        bad = (part > len(parts)) | (code > len(groups) * 3)
        part[bad] = 0
        code[bad] = 0
        return part, code, d

    yy, xx = np.mgrid[0:H, 0:W]

    def paint(part, code, depth):
        img = TONES[code].copy()
        fg = part > 0
        grp = np.where(code > 0, (code - 1) // 3, -1)
        tone = np.where(code > 0, (code - 1) % 3, 0)
        for g, spec in meta['patterns'].items():
            if g not in GI:
                continue
            m = grp == GI[g]
            if not m.any():
                continue
            kind = spec[0]
            if kind == 'speckle':
                hsh = (xx * 73856093 ^ yy * 19349663) % 97
                img[m & (hsh < 9)] = hexrgb(spec[1])
                img[m & (hsh >= 9) & (hsh < 15)] = hexrgb(spec[2])
                img[m & (hsh >= 15) & (hsh < 19)] = hexrgb(spec[3])
            elif kind == 'check':
                p = spec[1]
                lx = (xx % p) == 0
                ly = (yy % p) == 0
                img[m & lx & ~ly] = hexrgb(spec[2])
                img[m & ly & ~lx] = hexrgb(spec[3])
                img[m & lx & ly] = hexrgb(spec[4])
                dk = m & (tone == 2) & (lx | ly)
                img[dk] = (img[dk].astype(np.int32) * 3 // 4).astype(np.uint8)
            elif kind in ('curly', 'strands', 'stubble'):
                base = np.array(hexrgb(meta['groups'][g][0]), np.int32)
                lite = tuple(np.minimum(255, base * 5 // 4 + 12))
                darkc = hexrgb(meta['groups'][g][2])
                if kind == 'curly':
                    hsh = (xx * 73856093 ^ yy * 19349663) % 13
                    img[m & (hsh < 2) & (tone < 2)] = lite
                    img[m & (hsh == 3)] = darkc
                elif kind == 'strands':
                    col = (xx * 7 + (xx * xx) % 5) % 4
                    seg_ = ((xx * 2654435761) ^ ((yy + xx * 3) // 5) * 40503) % 6
                    img[m & (col == 0) & (seg_ != 0)] = darkc
                    img[m & (col == 2) & (seg_ == 1) & (tone < 2)] = lite
                else:
                    hsh = (xx * 73856093 ^ yy * 19349663) % 5
                    img[m & (hsh < 2)] = hexrgb(spec[1])
            elif kind == 'paisley':
                hsh = (xx * 73856093 ^ yy * 19349663) % 11
                img[m & (hsh == 0)] = hexrgb('#C9C9CF')
                img[m & (hsh == 5)] = hexrgb('#8C2E3A')
            elif kind == 'print':
                hsh = (xx * 2654435761 ^ yy * 40503) % 23
                img[m & (hsh < 5)] = hexrgb('#55524F')
        eps = 2.0 / span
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
            out |= fg & ((qp == 0) | ((qp != part) & (qd > depth + eps)))
        out &= ~NOOUT[part]
        img[out] = OUTL[code[out]]

        def put(x, y, col, okparts):
            if 0 <= x < W and 0 <= y < H and part[y, x] in okparts:
                img[y, x] = col

        for d in meta['decals']:
            k = d['kind']
            if k == 'line':
                col = hexrgb(d['color'])
                (u0, v0, d0), (u1, v1, d1) = d['a'], d['b']
                x0, y0, x1, y1 = int(np.floor(u0)), int(np.floor(v0)), int(np.floor(u1)), int(np.floor(v1))
                n = max(abs(x1 - x0), abs(y1 - y0), 1)
                for i in range(n + 1):
                    t = i / n
                    x = int(round(x0 + (x1 - x0) * t))
                    y = int(round(y0 + (y1 - y0) * t))
                    dz = d0 + (d1 - d0) * t
                    if 0 <= x < W and 0 <= y < H and part[y, x] == d['part'] and not out[y, x] \
                            and abs(depth[y, x] - dz) * span < 4:
                        img[y, x] = col
            elif k == 'pt':
                col = hexrgb(d['color'])
                u, v, dz = d['a']
                x, y = int(np.floor(u)), int(np.floor(v))
                if not (0 <= x < W and 0 <= y < H):
                    continue
                if part[y, x] != d['part'] or abs(depth[y, x] - dz) * span > 6:
                    continue
                img[y, x] = col
                if d.get('glow'):
                    for ox, oy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                        x2, y2 = x + ox, y + oy
                        if 0 <= x2 < W and 0 <= y2 < H and part[y2, x2] == d['part']:
                            img[y2, x2] = ((img[y2, x2].astype(np.int32) + np.array(col)) // 2).astype(np.uint8)
            elif k == 'face':
                ph = d['part']
                ok = {ph}
                okh = {ph, d['part2']}
                D = d['dir']
                (ax, ay, _), (bx, by, _) = d['eyes']
                eyes = sorted([(int(np.floor(ax)), int(np.floor(ay))), (int(np.floor(bx)), int(np.floor(by)))])
                # keep the eyes on one row and at least 4 px apart
                ey = min(e[1] for e in eyes)
                e0, e1 = eyes[0][0], eyes[1][0]
                if e1 - e0 < 5:
                    e1 = e0 + 5
                # nudge both towards the facing side: the face is turned that way
                e0 += D
                e1 += D
                brow = hexrgb(d['brow'])
                dark = hexrgb('#1E1A1C')
                white = hexrgb('#FBFBF6')
                gl = d.get('glasses')
                eyeh = 3 if d.get('hw', 34) / meta['cmpx'] > 24 else 2
                for ex in (e0, e1):
                    # pupil on the facing side, white behind it: the eye looks where the body faces
                    for oy in range(eyeh):
                        put(ex, ey + oy, dark, ok)
                        put(ex - D, ey + oy, white, ok)
                    if d.get('browthick', 1) > 1:
                        for bx_ in (ex - D, ex, ex + D):
                            put(bx_, ey - (3 if gl else 2), brow, okh)
                    else:
                        for bx_ in (ex - D, ex):
                            put(bx_, ey - (3 if gl else 2), brow, okh)
                if gl:
                    gc = hexrgb(d['gcol'])
                    for ex in (e0, e1):
                        cl, cr = min(ex, ex - D) - 1, max(ex, ex - D) + 1
                        for x in range(cl, cr + 1):
                            for y in (ey - 1, ey + eyeh):
                                if gl == 'round' and x in (cl, cr):
                                    continue
                                put(x, y, gc, ok)
                        for y in range(ey, ey + eyeh):
                            put(cl, y, gc, ok)
                            put(cr, y, gc, ok)
                    # bridge
                    for x in range(e0 + 2 if D > 0 else e0 + 1, e1 - (1 if D > 0 else 2)):
                        put(x, ey, gc, ok)
                    # temple arm towards the visible ear
                    near = e0 if D > 0 else e1
                    edge = (min(near, near - D) - 1) if D > 0 else (max(near, near - D) + 1)
                    for k2 in range(1, 4):
                        put(edge - D * k2, ey, gc, okh)
                nx, ny = int(np.floor(d['nose'][0])) + D, int(np.floor(d['nose'][1]))
                ncol = hexrgb(d['nosecol'])
                put(nx + D, ny, ncol, ok)
                put(nx + D, ny - 1, ncol, ok)
                mx, my = int(np.floor(d['mouth'][0])) + D, int(np.floor(d['mouth'][1]))
                mc = hexrgb('#C9706A') if d['beard'] else hexrgb(d['mouthcol'])
                for ox, oy in ((-1, -1), (0, 0), (1, 0), (2, -1)):
                    put(mx + ox * 1, my + oy, mc, ok)
                if d['beard']:
                    put(mx, my + 1, hexrgb('#E7DCD2'), ok)
                if d.get('blush'):
                    for ex in (e0, e1):
                        put(ex - D, ey + eyeh + 1, hexrgb('#EFA393'), ok)
                        put(ex - 2 * D, ey + eyeh + 1, hexrgb('#EFA393'), ok)
                if d.get('piercings'):
                    put(mx + (2 if D > 0 else -1), my, hexrgb('#E8E6DE'), ok)
                    put(e1 + 1 if D > 0 else e0 - 1, ey - 3, hexrgb('#E8E6DE'), okh)
                for (u, v, dz) in d['earring']:
                    x, y = int(np.floor(u)), int(np.floor(v))
                    if not (0 <= x < W and 0 <= y < H) or abs(depth[y, x] - dz) * span > 3:
                        continue
                    put(x, y + 1, hexrgb(d.get('ecol', '#E9C25A')), ok)
                    put(x, y + 2, hexrgb(d.get('ecol', '#E9C25A')), ok)
                if d.get('shine'):
                    sx, sy = int(np.floor(d['shine'][0])), int(np.floor(d['shine'][1]))
                    for ox in (0, 1, 2):
                        put(sx + ox - D, sy + 2, hexrgb('#FFF3E6'), ok)
        return img, fg

    part, code, depth = load('')
    img, fg = paint(part, code, depth)
    if meta['mode'] == 'room':
        ppart, pcode, pdepth = load('p')
        pimg, pfg = paint(ppart, pcode, pdepth)
        see = OCC[part] & HEAD[ppart] & (pdepth > depth + 1.0 / span)
        # outline the see-through head so it reads through the screen
        img[see] = ((img[see].astype(np.int32) * 2 + pimg[see].astype(np.int32) * 3) // 5).astype(np.uint8)
        print('see-through px', int(see.sum()))
    final = np.empty((H, W, 3), np.uint8)
    final[:] = BG
    final[fg] = img[fg]
    # floating tags: drawn on top, moved off people (first clear spot near the anchor)
    WHOA = np.array([False] + [bool(p.get('who')) for p in parts])
    pmask = WHOA[part]
    taken = np.zeros((H, W), bool)
    for t in meta.get('tags', []):
        u, v, _ = t['a']
        txt = t['text']
        tw = text_width(txt) + 4
        ax, ay = int(round(u)), int(round(v))
        best = None
        for dy in (0, -6, 6, -12, 12, -18, 18, -24, 24, -30):
            for dx in (0, -12, 12, -24, 24):
                x0, y0 = ax - tw // 2 + dx, ay - 11 + dy
                if x0 < 1 or y0 < 1 or x0 + tw >= W - 1 or y0 + 10 >= H - 1:
                    continue
                bad = pmask[y0 - 1:y0 + 10, x0 - 1:x0 + tw + 1].sum() + 50 * taken[y0 - 1:y0 + 10, x0 - 1:x0 + tw + 1].sum()
                if best is None or bad < best[0]:
                    best = (bad, x0, y0, dx, dy)
                if bad == 0:
                    break
            if best and best[0] == 0:
                break
        if best is None:
            continue
        _, x0, y0, dx, dy = best
        bgc = hexrgb('#5B3066') if txt == 'plumjuice' else hexrgb('#2B2F36')
        # leader from the tag to the anchor when it had to move
        if dx or dy:
            n = max(abs(dx), abs(dy), 1)
            for k in range(n + 1):
                x = int(round(ax + (-dx) * 0 + (x0 + tw // 2 - ax) * k / n))
                y = int(round(ay + (y0 + 9 - ay) * k / n))
                if 0 <= x < W and 0 <= y < H and not pmask[y, x]:
                    final[y, x] = bgc
        for y in range(y0, y0 + 9):
            for x in range(x0, x0 + tw):
                if (y in (y0, y0 + 8)) and (x in (x0, x0 + tw - 1)):
                    continue
                final[y, x] = bgc
        draw_text(final, x0 + 2, y0 + 2, txt, hexrgb('#F3F1E8'))
        if not (dx or dy):
            final[y0 + 9, ax - 1:ax + 2] = bgc
            final[y0 + 10, ax] = bgc
        taken[y0:y0 + 9, x0:x0 + tw] = True
    Image.fromarray(final).save(f'{PASS}/art.png')
    # per-person boxes (for the people sheet and the comparison)
    boxes = {}
    who = [None] + [p.get('who') for p in parts]
    for i, w in enumerate(who):
        if not w:
            continue
        m = part == i
        if not m.any():
            continue
        ys, xs = np.nonzero(m)
        b = boxes.setdefault(w, [W, H, 0, 0])
        boxes[w] = [min(b[0], xs.min()), min(b[1], ys.min()), max(b[2], xs.max()), max(b[3], ys.max())]
    boxes = {k: [int(x) for x in v] for k, v in boxes.items()}
    json.dump(dict(boxes=boxes, people=meta['people'], regions=meta.get('regions', {}), cmpx=meta['cmpx']),
              open(f'{PASS}/post.json', 'w'))
    print('wrote', f'{PASS}/art.png')


if __name__ == '__main__':
    run(sys.argv[1])
