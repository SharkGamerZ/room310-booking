"""Short trimmed full beard: a thin even shell on the jaw and chin, plus two thin moustache lobes.

Wrapped from `beard_vladimiro` of the legacy export, body unchanged. In his photo the beard is close-cropped
stubble, a little denser on the chin. The shell hugs the head's rounded lower section only just proud of the
skin, wraps under the chin and narrows along the jaw to a thin point that sinks into the head before the ear,
so it never reads as a strap. It stops under the painted mouth; the two flat lobes rest over the upper lip,
barely proud of the face. The legacy look set `stache=False`, so this part never paints the moustache stripe:
it carries no `moustache` or `stache` tag and the face stays skin above the lip. Channel `main` is the beard,
a flat cloth tone (the legacy `b-vla-l` material was not a hair material, so no two-tone strands).
"""

import math

from lib.hair import rrect_azimuth
from lib.legacy_tess import fixed_diagonal

META = dict(
    id='short-full', name='Short full beard', category='beard',
    tags=['beard', 'short', 'full', 'stubble'],
    author='room310', licence='CC0-1.0', legacy=True, layer=1,
    channels={'main': dict(label='Beard', default='#5a3e29', family='cloth')},
)


def build(ctx):
    hw, hd, h0, hh, h1, shh = ctx.hw, ctx.hd, ctx.h0, ctx.hh, ctx.h1, ctx.shh
    M = ctx.M_head
    p = ctx.part('head')
    c = ctx.channel('main')
    u = shh
    cham = 9.5 * shh

    def section(z):
        ax, ay = hw / 2, hd / 2
        if z > h1 - 8.5 * u:
            q = min(1.0, (z - (h1 - 8.5 * u)) / (8.5 * u))
            inset = 8.5 * u * (1.0 - math.sqrt(max(0.0, 1.0 - q * q)))
            ax -= inset
            ay -= inset
        if z < h0 + 8.0 * u:
            q = min(1.0, (h0 + 8.0 * u - z) / (8.0 * u))
            inset = 8.0 * u * (1.0 - math.sqrt(max(0.0, 1.0 - q * q)))
            ax -= inset
            ay -= inset
        return ax, ay

    def smooth(q):
        q = min(1.0, max(0.0, q))
        return q * q * (3.0 - 2.0 * q)

    def edge_z(a):
        t = abs(a)
        # the bottom edge wraps under the chin and rises along the jaw line; the top edge sits just under the
        # painted mouth, climbs a little over the cheeks and then drops to meet the bottom edge, so the beard
        # narrows to a thin jaw line in front of the ear instead of ending as a blunt strap
        zb = h0 + u * (0.3 + 4.6 * smooth(t / 76.0))
        zt = h0 + hh * (0.250 + 0.065 * smooth((t - 12.0) / 48.0))
        q = smooth((t - 40.0) / 36.0)
        return zb, zt + (zb + 0.9 * u - zt) * q

    def thickness(a, row):
        t = abs(a)
        # a little denser on the chin, thin stubble along the jaw, and the two ends sink inside the head in
        # front of the ears
        if t <= 22.0:
            w = 0.70
        elif t <= 50.0:
            w = 0.70 - 0.20 * smooth((t - 22.0) / 28.0)
        else:
            w = 0.50 - 0.80 * smooth((t - 50.0) / 26.0)
        # soft top and bottom lips, so the shell never ends as a step
        return w * (0.25, 1.0, 1.0, 0.05)[row]

    def point(a, t, off):
        zb, zt = edge_z(a)
        z = zb + (zt - zb) * t
        ax, ay = section(z)
        # the head's own corner radius, so the thin shell hugs the jaw corners instead of letting them poke through
        rr = min(cham, 0.95 * min(ax, ay))
        th = math.radians(90.0 + a)
        cx, cy = rrect_azimuth(th, ax, ay, rr)
        co, si = math.cos(th), math.sin(th)
        x = cx + off * u * co
        # never wider than the head, from the front or the 3/4 views
        lim = ax - 0.10 * u
        if abs(x) > lim:
            x = lim if x > 0 else -lim
        return (x, cy + off * u * si, z)

    # One closed band: an outer skin just proud of the face, an inner one tucked into the head, and a rim at
    # the top, the bottom and both ends.
    n = 14
    azs = [-76.0 + 152.0 * i / n for i in range(n + 1)]
    rows = (0.0, 0.3, 0.7, 1.0)
    nr = len(rows)
    verts = []
    for layer in (0, 1):
        for a in azs:
            for r in range(nr):
                # the inner skin stays under the outer one, also where the two ends sink into the head
                off = thickness(a, r)
                if layer == 1:
                    off = min(-0.35, off - 0.30)
                verts.append(point(a, rows[r], off))

    def ix(layer, i, r):
        return layer * (n + 1) * nr + i * nr + r

    faces = []
    for i in range(n):
        for r in range(nr - 1):
            faces.append((ix(0, i, r), ix(0, i + 1, r),
                          ix(0, i + 1, r + 1), ix(0, i, r + 1)))
            faces.append((ix(1, i + 1, r), ix(1, i, r),
                          ix(1, i, r + 1), ix(1, i + 1, r + 1)))
        top = nr - 1
        faces.append((ix(0, i, top), ix(1, i, top), ix(1, i + 1, top),
                      ix(0, i + 1, top)))
        faces.append((ix(0, i, 0), ix(0, i + 1, 0), ix(1, i + 1, 0),
                      ix(1, i, 0)))
    for i, flip in ((0, False), (n, True)):
        for r in range(nr - 1):
            quad = (ix(0, i, r), ix(1, i, r),
                    ix(1, i, r + 1), ix(0, i, r + 1))
            faces.append(quad[::-1] if flip else quad)
    p.mesh('beard', verts, faces, c, M=M)

    # moustache: two thin, flat lobes over the upper lip, barely proud of the face so they never poke out in profile
    for sx in (-1, 1):
        r, sy = 3.0, 0.20
        p.lump('stache%d' % sx,
               (sx * hw * 0.145, hd / 2 + 0.45 * u - r * u * sy, h0 + hh * 0.368),
               r * u, c, M=M, scale=(1.10, sy, 0.20), rot=math.radians(-6 * sx))
    fixed_diagonal(ctx)
