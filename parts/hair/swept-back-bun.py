"""Swept-back hair with a bun: a rounded cap combed back off the face, darker strands, a high round bun.

Wrapped from `hair_saverio` of the legacy export, body unchanged (Saverio's current cut). A rounded cap follows the
hairline (high over the forehead, low at the nape) with a little lift over the crown; five darker combed strands
run from the hairline over the crown and converge on the bun, so from above the cap reads as swept-back hair, not
a helmet. Two soft side sweeps go back over the temples and a thin wisp hangs in front of each ear. No fringe: the
forehead and both eyes stay open. The big round bun sits high on the back of the head so it breaks the silhouette
from every room camera; its knot is not a hair material (the pixel pass draws no outline between two hair parts, so
a hair-material bun would melt into the back of the head) and a thin dark tie ring sits between root and knot. The
cap, the strands, the side sweeps and the wisps are the `hair-crown` sub-mesh a cap hides, the raised front is
`hair-fringe` (a headband hides it); the bun and its tie stay on the head under any hat. Channels: `main` the hair,
`dark` the combed strands and the bun root, `bun` the knot.
"""

import math

from mathutils import Matrix, Vector

from lib.hair import hair_dome
from lib.hairclump import coil
from lib.legacy_tess import fixed_diagonal

META = dict(
    id='swept-back-bun', name='Swept-back hair with a bun', category='hair',
    tags=['swept-back', 'bun', 'medium'],
    author='room310', licence='CC0-1.0', legacy=True, layer=1,
    channels={
        'main': dict(label='Hair', default='#30231d', family='hair'),
        'dark': dict(label='Combed strands', default='#241a16', family='hair'),
        'bun': dict(label='Bun', default='#4e3523', family='cloth'),
    },
)

DOME_TOP = 3.4
EDGE = [(0, 0.835), (22.5, 0.820), (45, 0.775), (67.5, 0.690), (90, 0.640), (112.5, 0.470), (135, 0.320),
        (157.5, 0.180), (180, 0.170)]
# the fixed colour of the thin tie ring between the bun root and the knot (the legacy `boot` material)
TIE = '#211f1f'


def dome_z(geo, x, y, top=DOME_TOP, taper=2.6):
    """Height of the smooth hair cap over the head point (x, y).

    Mirrors the rounded section `hair_dome` sweeps (same margins and crown taper), so strands laid at this
    height rest on the cap instead of floating or sinking into it.
    """
    hw, hd, h0, hh, h1, u = geo['hw'], geo['hd'], geo['h0'], geo['hh'], geo['h1'], geo['shh']
    r_head, r_corner = 8.5 * u, 11.9 * u
    z_top = h1 + top * u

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
            k = (1.0 - q ** taper) ** (1.0 / taper)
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


def strand(p, key, M, geo, c, pts, width, thick, lift=0.35):
    """A flat combed strand lying on the cap along the head points `pts`.

    Each (x, y) is dropped onto the cap; the ribbon is `width` wide across the stroke and `thick` deep along the
    outward normal, so from above it reads as one darker swept-back line.
    """
    h1, u = geo['h1'], geo['shh']
    centre = Vector((0.0, 0.0, h1 - 12.0 * u))
    path = []
    for x, y in pts:
        z = dome_z(geo, x, y)
        point = Vector((x, y, z))
        normal = (point - centre).normalized()
        path.append((point + normal * lift, normal))
    rings = []
    for i, (point, normal) in enumerate(path):
        nxt = path[min(i + 1, len(path) - 1)][0]
        prev = path[max(i - 1, 0)][0]
        tangent = (nxt - prev).normalized()
        side = tangent.cross(normal).normalized()
        up = side.cross(tangent).normalized()
        rings.append([tuple(point + side * (sa * width / 2) + up * (sb * thick / 2))
                      for sa, sb in ((1, 1), (-1, 1), (-1, -1), (1, -1))])
    p.tube(key, rings, c, M=M, closed=False, caps=True)


def build(ctx):
    hw, hd, h0, hh, h1, u = ctx.hw, ctx.hd, ctx.h0, ctx.hh, ctx.h1, ctx.shh
    geo = ctx.geo
    M = ctx.M_head
    c, dark, bun = ctx.channel('main'), ctx.channel('dark'), ctx.channel('bun')
    head = ctx.part('head')
    crown = ctx.part('head', tag='hair-crown')
    fringe = ctx.part('head', tag='hair-fringe')
    hair_dome(crown, 'h', M, c, geo, top=DOME_TOP, rings=(0.0, 0.26, 0.50, 0.72, 0.88, 0.97), sides=16,
              edge=EDGE)
    # soft volume: a raised front where the hair lifts off the forehead and two side sweeps over the temples
    for i, (fx, fy, fz, r, sx, sy, sz, rot) in enumerate([
            (0.00, 0.34, 0.965, 4.4, 1.30, 0.95, 0.42, 0),
            (-0.40, 0.04, 0.850, 3.6, 0.62, 1.55, 0.62, 8),
            (0.40, 0.04, 0.850, 3.6, 0.62, 1.55, 0.62, -8)]):
        (fringe if i == 0 else crown).lump('wave%d' % i, (hw * fx, hd * fy, h0 + hh * fz), r * u, c, M=M,
                                           scale=(sx, sy, sz), rot=math.radians(rot))
    # combed strands: from just behind the hairline over the crown down to the bun, fanning in at the back
    y_back = -hd / 2 - 0.4 * u
    for i, xf in enumerate((-0.34, -0.17, 0.0, 0.17, 0.34)):
        x0, x1 = hw * xf, hw * xf * 0.30
        pts = []
        for k in range(6):
            t = k / 5.0
            s = t * t * (3.0 - 2.0 * t)
            pts.append((x0 + (x1 - x0) * s, hd * 0.34 + (y_back - hd * 0.34) * t))
        strand(crown, 'strand%d' % i, M, geo, dark, pts, width=1.35 * u, thick=0.45 * u, lift=0.15)
    # loose strands at the temples: a slim wisp each side, in front of the ears, above the eye line
    for sx in (-1, 1):
        crown.lump('wisp%d' % sx, (sx * hw * 0.490, hd * 0.30, h0 + hh * 0.660), 2.6 * u, c, M=M,
                   scale=(0.50, 0.60, 1.05), rot=math.radians(10 * sx))
    # the bun: a big round knot high at the back, proud of the cap, on a short gathered root, with a thin dark
    # tie ring between root and knot
    bz = h0 + hh * 0.965
    by = -hd / 2 - 4.6 * u
    head.lump('bunroot', (0.0, -hd / 2 - 1.2 * u, bz - 1.4 * u), 4.4 * u, dark, M=M, scale=(1.0, 0.85, 0.90))
    # round 1211b: the bun is wound as a spiral (hairclump.coil), so it reads as twisted hair, not as a ball
    coil(head, 'bun', bun, M, (0.0, by + 0.6 * u, bz - 4.6 * u), 4.2 * u, 7.6 * u, turns=1.3, stations=13,
         sides=7, thick=4.4 * u, axis_tilt=(0.0, -0.6 * u))
    tie = ctx.fx('tie', TIE)
    for k in range(8):
        th = 2.0 * math.pi * k / 8.0
        Mring = (M @ Matrix.Translation((4.0 * u * math.cos(th), -hd / 2 - 2.5 * u,
                                         bz + 3.7 * u * math.sin(th)))
                 @ Matrix.Rotation(-th, 4, 'Y'))
        head.box('buntie%d' % k, (-0.30 * u, -0.35 * u, -0.80 * u), (0.30 * u, 0.35 * u, 0.80 * u), tie,
                 M=Mring)
    fixed_diagonal(ctx)
