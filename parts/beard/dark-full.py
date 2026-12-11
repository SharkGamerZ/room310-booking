"""Short, full, neatly trimmed dark beard with a full moustache.

Wrapped from `beard_desensi` of the legacy export (De Sensi), body unchanged. One continuous closed shell wraps
the lower face from ear to ear. Each azimuth column is a closed profile: the outer skin rises from a rounded
edge under the jaw, over the chin and cheeks, to a soft lip at the top; the inner skin runs back down just
inside the head surface. The bottom rounding is tighter than the head's own, so the beard covers the jaw
corners instead of leaving skin under them, and the chin edge is one broad flat curve, never a V or a point.
The top edge sits just under the painted mouth in front and climbs over the cheeks to short sideburns in front
of the ears. Both ends sink inside the head, so no dark line shows on the side or back silhouette. A full dark
moustache joins the shell at the corners of the mouth. Channel `main` (hair family) is the whole beard.
"""

import math

from lib.hair import rrect_azimuth
from lib.legacy_tess import fixed_diagonal

META = dict(
    id='dark-full', name='Dark full beard', category='beard',
    tags=['beard', 'short', 'full', 'moustache'],
    author='room310', licence='CC0-1.0', legacy=True, layer=1,
    channels={'main': dict(label='Beard', default='#3b2d23', family='hair')},
)


def smooth(x, a, b):
    """Smoothstep of x from a to b, clamped to 0..1."""
    q = min(1.0, max(0.0, (x - a) / (b - a)))
    return q * q * (3.0 - 2.0 * q)


def build(ctx):
    hw, hd, h0, hh, shh = ctx.hw, ctx.hd, ctx.h0, ctx.hh, ctx.shh
    M = ctx.M_head
    p = ctx.part('head')
    c = ctx.channel('main')
    u = shh
    sm = smooth
    rr0 = min(11.9 * u, 0.95 * min(hw / 2, hd / 2))
    Rb = 4.5 * u          # rounding of the beard edge under the jaw

    def head_n(z):
        # the head's own surface as an offset from its straight sides
        q = min(1.0, max(0.0, (h0 + 8.0 * u - z) / (8.0 * u)))
        return -8.0 * u * (1.0 - math.sqrt(max(0.0, 1.0 - q * q)))

    def top_z(t):
        # under the mouth in front, a quick climb past the mouth corners, a gentle slope over the cheeks
        # below the lenses, sideburns at the ears. The cheeks stay a little under the lens bottoms, so at
        # room size a row of skin parts the beard from the glasses.
        return h0 + hh * (0.255 + 0.080 * sm(t, 12.0, 30.0)
                          + 0.020 * sm(t, 30.0, 62.0)
                          + 0.005 * sm(t, 62.0, 84.0))

    def low_z(t):
        # lowest point of the outer skin: one broad chin edge a little under the jaw, rising along the jaw
        # corners towards the ears
        return h0 + u * (-1.6 + 1.4 * sm(t, 8.0, 46.0)
                         + 3.0 * sm(t, 46.0, 68.0)
                         + 6.2 * sm(t, 64.0, 86.0))

    def thick(t):
        # an even short pile over chin and cheeks, a touch fuller on the chin, sinking under the skin only
        # at the two ends
        return u * (1.25 + 0.30 * (1.0 - sm(t, 0.0, 30.0))
                    - 1.95 * sm(t, 56.0, 84.0))

    def at(a, n, z):
        th = math.radians(90.0 + a)
        ax, ay = hw / 2 + n, hd / 2 + n
        rr = max(0.5 * u, rr0 + n)
        x, y = rrect_azimuth(th, ax, ay, rr)
        # never wider than the head at the same height, seen from the front or from behind: the jaw
        # corners round like the head's own
        lim = hw / 2 - 0.15 * u + head_n(z)
        x = max(-lim, min(lim, x))
        return (x, y, z)

    def ring(a):
        t = abs(a)
        T = thick(t)
        zl, zt = low_z(t), top_z(t)
        zc = zl + Rb + T              # centre height of the bottom rounding
        zc = min(zc, zt - 1.6 * u)
        R = Rb + T
        pts = []
        # outer skin: the rounded edge under the jaw, from below to the side
        for psi in (90.0, 62.0, 34.0, 0.0):
            ps = math.radians(psi)
            pts.append(at(a, -Rb + R * math.cos(ps), zc - R * math.sin(ps)))
        # straight run over chin and cheeks, then a soft rounded top lip
        for f in (0.40, 0.78):
            pts.append(at(a, T, zc + (zt - 1.1 * u - zc) * f))
        pts.append(at(a, T * 0.92, zt - 0.9 * u))
        pts.append(at(a, T * 0.50, zt))
        # inner skin: back down just inside the head
        inner = -0.35 * u - 0.6 * u * sm(t, 60.0, 84.0)
        zi = max(h0 + 0.3 * u, zl + 0.6 * u)
        for f in (0.0, 0.30, 0.60, 0.85, 1.0):
            z = zt + (zi - zt) * f
            pts.append(at(a, head_n(z) + inner, z))
        return pts

    azs = [-84.0 + 168.0 * i / 22.0 for i in range(23)]
    rings = [ring(a) for a in azs]
    m = len(rings[0])
    verts = [v for rg in rings for v in rg]
    faces = []
    for i in range(len(azs) - 1):
        for k in range(m):
            k2 = (k + 1) % m
            faces.append((i * m + k, (i + 1) * m + k,
                          (i + 1) * m + k2, i * m + k2))
    last = (len(azs) - 1) * m
    faces.append(tuple(range(m)))
    faces.append(tuple(last + k for k in reversed(range(m))))
    p.mesh('beard', verts, faces, c, M=M)

    def front_lump(name, x, z, r, sx, sy, sz, out=1.0, rot=0.0):
        ry = r * u * sy
        p.lump(name, (x, hd / 2 + out * u - ry, z), r * u, c, M=M, scale=(sx, sy, sz), rot=math.radians(rot))

    # full dark moustache over the upper lip, above the painted mouth; the corner lobes run down onto the
    # top lip of the shell at the mouth corners
    for sx in (-1, 1):
        front_lump('stache%d' % sx, sx * hw * 0.110, h0 + hh * 0.352, 3.6, 1.20, 0.40, 0.36, out=1.25,
                   rot=-7 * sx)
        front_lump('stacorner%d' % sx, sx * hw * 0.225, h0 + hh * 0.300, 2.6, 0.80, 0.42, 0.75, out=1.15)
    fixed_diagonal(ctx)
