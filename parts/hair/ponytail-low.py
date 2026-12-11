"""Long almost fully grey hair pulled back into one low ponytail: a rounded cap over the skull.

Wrapped from `hair_pontarelli` of the legacy export, body unchanged (owner's look, 2026-12-10).
The cap follows the same hairline as a short cut (ears free, low at the nape) and carries soft volume
over the temples. Darker and near-white strands are combed from the hairline over the crown and
converge on the tie, so the grey reads as salt and pepper; the sides keep only small wisps by the ears
and one thick tail falls from the nape between the shoulder blades. Channels: `main` is the grey,
`dark` and `white` the two strand greys, `tie` the dark elastic.
"""

import math

from mathutils import Vector

from lib.hair import hair_dome, hair_lock
from lib.legacy_tess import fixed_diagonal

META = dict(
    id='ponytail-low', name='Low ponytail', category='hair',
    tags=['long', 'ponytail', 'grey', 'salt-and-pepper', 'low'],
    author='room310', licence='CC0-1.0', legacy=True, layer=1,
    channels={
        'main': dict(label='Hair', default='#87847f', family='hair'),
        'dark': dict(label='Dark streak', default='#6c6a65', family='hair'),
        'white': dict(label='Light streak', default='#e2e0da', family='hair'),
        'tie': dict(label='Tie', default='#211f1f', family='cloth'),
    },
)

TOP = 2.0
TAPER = 2.0


def dome_z(geo, x, y):
    """Height of the hair cap over the head point (x, y), mirroring `hair_dome` (Saverio's helper)."""
    hw, hd, h0, hh, h1, u = (geo['hw'], geo['hd'], geo['h0'], geo['hh'],
                             geo['h1'], geo['shh'])
    r_head, r_corner = 8.5 * u, 11.9 * u
    z_top = h1 + TOP * u

    def section(z):
        ax, ay = hw / 2, hd / 2
        if z > h1 - r_head:
            q = min(1.0, (z - (h1 - r_head)) / r_head)
            inset = r_head * (1.0 - math.sqrt(max(0.0, 1.0 - q * q)))
            ax -= inset
            ay -= inset
        k = 1.0
        if z > h1:
            q = (z - h1) / (z_top - h1)
            k = (1.0 - q ** TAPER) ** (1.0 / TAPER)
        t = min(1.0, max(0.0, (z - (h1 - 16 * u)) / (16 * u)))
        mm = (1.0 + 2.2 * t * t * (3.0 - 2.0 * t)) * u
        return (ax + mm) * k, (ay + mm) * k

    def inside(z):
        ax, ay = section(z)
        if abs(x) > ax or abs(y) > ay:
            return False
        rr = min(r_corner, 0.95 * min(ax, ay))
        dx = max(0.0, abs(x) - (ax - rr))
        dy = max(0.0, abs(y) - (ay - rr))
        return math.hypot(dx, dy) <= rr

    lo, hi = h0 + 0.55 * hh, z_top
    if not inside(lo):
        return lo
    for _ in range(40):
        mid = (lo + hi) * 0.5
        if inside(mid):
            lo = mid
        else:
            hi = mid
    return lo


def build(ctx):
    hw, hd, h0, hh, h1, shh = ctx.hw, ctx.hd, ctx.h0, ctx.hh, ctx.h1, ctx.shh
    M = ctx.M_head
    p = ctx.part('head')
    c = ctx.channel('main')
    dark = ctx.channel('dark')
    white = ctx.channel('white')
    u = shh
    hair_dome(p, 'h', M, c, ctx.geo, top=TOP, taper=TAPER,
              rings=(0.0, 0.26, 0.50, 0.72, 0.88, 0.97), sides=16,
              edge=[(0, 0.82), (22.5, 0.80), (45, 0.74), (67.5, 0.66),
                    (90, 0.60), (112.5, 0.44), (135, 0.30),
                    (157.5, 0.20), (180, 0.14)])
    # soft volume where the hair sweeps back over the temples, and a low swell at the crown
    for i, sx in enumerate((-1, 1)):
        p.lump('temple%d' % i, (sx * hw * 0.40, hd * 0.04, h0 + hh * 0.74),
               4.4 * u, c, M=M, scale=(0.62, 1.55, 0.85), rot=math.radians(-8 * sx))
    p.lump('crown', (0.0, -hd * 0.12, h0 + hh * 0.96), 5.6 * u, c, M=M,
           scale=(1.15, 1.30, 0.42))

    def strand(name, col, pts, width, thick=0.45 * u):
        centre = Vector((0.0, 0.0, h1 - 12.0 * u))
        path = []
        for x, y in pts:
            point = Vector((x, y, dome_z(ctx.geo, x, y)))
            normal = (point - centre).normalized()
            path.append((point + normal * 0.14, normal))
        rings = []
        for i, (point, normal) in enumerate(path):
            nxt = path[min(i + 1, len(path) - 1)][0]
            prev = path[max(i - 1, 0)][0]
            tangent = (nxt - prev).normalized()
            side = tangent.cross(normal).normalized()
            up = side.cross(tangent).normalized()
            rings.append([tuple(point + side * (sa * width / 2) + up * (sb * thick / 2))
                          for sa, sb in ((1, 1), (-1, 1), (-1, -1), (1, -1))])
        p.tube(name, rings, col, M=M, closed=False, caps=True)

    y_back = -hd / 2 - 0.4 * u
    y_front = hd * 0.36
    # combed strands, pulled back from the hairline towards the tie
    layout = [(-0.44, dark), (-0.34, white), (-0.24, dark), (-0.13, white),
              (0.13, dark), (0.24, white), (0.34, dark), (0.44, white)]
    for i, (xf, col) in enumerate(layout):
        x0, x1 = hw * xf, hw * xf * 0.22
        pts = []
        for k in range(7):
            t = k / 6.0
            s = t * t * (3.0 - 2.0 * t)
            pts.append((x0 + (x1 - x0) * s, y_front + (y_back - y_front) * t))
        strand('strand%d' % i, col, pts, width=1.25 * u)
    # the parting: a thin dark line, only over the front half of the crown
    strand('part', dark, [(0.0, y_front - k * hd * 0.10) for k in range(5)],
           width=0.6 * u, thick=0.35 * u)
    # small wisps by the ears and in front of them
    for sx in (-1, 1):
        hair_lock(p, 'wisp%d' % sx, M, c, sx * (hw / 2 + 1.3), -hd * 0.10,
                  h0 + hh * 0.58, h0 + hh * 0.20, 2.8, 1.4, 1.8, 1.0,
                  bend_x=-0.3 * sx, bend_y=1.0, wig=0.5, sides=4, bands=3)
        hair_lock(p, 'fwisp%d' % sx, M, white, sx * (hw / 2 - 0.4), hd * 0.22,
                  h0 + hh * 0.62, h0 + hh * 0.36, 1.8, 1.0, 1.2, 0.8,
                  bend_x=0.2 * sx, bend_y=0.6, wig=0.3, sides=4, bands=2)
    # the ponytail: gathered at the nape under the converging strands, a thick dark tie, then one tail
    ty = -hd / 2 - 1.2 * u
    tz = h0 + hh * 0.30
    p.lump('ptroot', (0.0, ty - 0.8 * u, tz + 1.6 * u), 5.0 * u, c, M=M,
           scale=(1.05, 0.90, 1.0))
    p.box('ptie', (-3.0 * u, ty - 4.2 * u, tz - 1.8 * u),
          (3.0 * u, ty - 0.2 * u, tz + 0.2 * u), ctx.channel('tie'), M=M, rv=1.0 * u,
          seg=1)
    hair_lock(p, 'tail', M, dark, 0.0, ty - 2.8 * u, tz - 0.6 * u,
              h0 - hh * 0.72, 8.6 * u, 5.2 * u, 6.2 * u, 3.8 * u,
              bend_x=0.0, bend_y=-2.0 * u, wig=1.6 * u, sides=6, bands=6)
    hair_lock(p, 'tail2', M, white, 1.7 * u, ty - 5.4 * u, tz - 1.4 * u,
              h0 - hh * 0.60, 3.0 * u, 1.8 * u, 2.2 * u, 1.4 * u,
              bend_x=0.9 * u, bend_y=-1.2 * u, wig=1.0 * u, sides=4, bands=4)
    fixed_diagonal(ctx)
