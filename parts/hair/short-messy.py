"""Short messy hair: a smooth shell round the back and sides, a rounded crown with a few knobs and a ragged fringe.

Three sub-meshes so hats can sit on it: the crown is `hair-crown` (a cap hides it), the fringe is
`hair-fringe` (a beanie hides it too), the shell round the ears and the nape is always shown.
Channel `main` is the hair colour. Authored on the reference head with the SDK's shell helpers.

The side shell is a single curved surface on the head's own rounded section, tapered to a point at
the temples and tucked under the crown, so from behind and the side it reads as hair over the skull
instead of a box wall.
"""

import math

from lib.hair import fringe_row, hair_bumps, rrect_azimuth

META = dict(
    id='short-messy', name='Short messy', category='hair', tags=['short', 'messy'],
    author='room310', licence='CC0-1.0', layer=1,
    channels={'main': dict(label='Hair', default='#3a2a23', family='hair')},
)


def build(ctx):
    hw, hd, h0, hh, h1, shh = ctx.hw, ctx.hd, ctx.h0, ctx.hh, ctx.h1, ctx.shh
    M = ctx.M_head
    c = ctx.channel('main')
    geo = ctx.geo
    shell = ctx.part('head')
    crown = ctx.part('head', tag='hair-crown')
    fringe = ctx.part('head', tag='hair-fringe')
    u = shh
    o = 1.4
    r_top, r_bot = 8.5 * u, 8.0 * u
    # the shell's corners are concentric with the head's own bevel plus the offset, so it blends
    # into the crown box below its top bevel
    r_corner = 9.5 * u
    z_band = h1 - 8.5 * u

    def table(edge, deg):
        for k in range(len(edge) - 1):
            a0, v0 = edge[k]
            a1, v1 = edge[k + 1]
            if deg <= a1:
                return h0 + hh * (v0 + (v1 - v0) * (deg - a0) / (a1 - a0))
        return h0 + hh * edge[-1][1]

    def section(z):
        ax, ay = hw / 2, hd / 2
        inset = 0.0
        if z > h1 - r_top:
            q = min(1.0, (z - (h1 - r_top)) / r_top)
            inset = r_top * (1.0 - math.sqrt(max(0.0, 1.0 - q * q)))
        elif z < h0 + r_bot:
            q = min(1.0, (h0 + r_bot - z) / r_bot)
            inset = r_bot * (1.0 - math.sqrt(max(0.0, 1.0 - q * q)))
        return ax - inset, ay - inset, inset

    def surf(th, deg, z, g):
        ax, ay, inset = section(z)
        ax += g
        ay += g
        rr = min(max(r_corner - inset, 1.0 * u) + g, 0.95 * min(ax, ay))
        return rrect_azimuth(th, ax, ay, rr)

    # the sides and the back: one curved band from the nape up under the crown, tapering to a
    # point in front of the ears so both ears stay free and the wall never reads as a slab
    d0 = 46.0
    na = 22
    rows = (0.0, 0.42, 0.76, 1.0)
    m = len(rows)
    edge = [(46, 0.780), (56, 0.740), (65, 0.700), (75, 0.620), (90, 0.520), (110, 0.400),
            (140, 0.300), (165, 0.265), (180, 0.255)]
    verts, faces = [], []
    for k in range(na + 1):
        deg_s = d0 + (360.0 - 2 * d0) * k / na
        th = math.radians(90.0 + deg_s)
        deg = abs((deg_s + 180) % 360 - 180)
        zb = table(edge, deg)
        for r in rows:
            z = zb + (z_band - zb) * r
            x, y = surf(th, deg, z, o - 0.2)
            verts.append((x, y, z))
    for k in range(na):
        for r in range(m - 1):
            faces.append((k * m + r, (k + 1) * m + r, (k + 1) * m + r + 1, k * m + r + 1))
    shell.mesh('band', verts, faces, c, M=M)

    # the crown: a rounded block over the top of the head, a little wider than the skull
    # the bevels are concentric with the head's own (9.5 and 8.5 head units, seg 2), plus the shell
    # offset, so no bare skin shows at the corners of the crown
    crown.box('crown', (-hw / 2 - o, -hd / 2 - o, h1 - 9 * u), (hw / 2 + o, hd / 2 + o - 3, h1 + 2.2), c,
              M=M, rv=9.5 * u + o, rt=8.5 * u + o, seg=2)
    hair_bumps(crown, 'bump', M, c, geo, [(-8, -2, 2.4), (6, 4, 2.6), (0, -9, 2.2), (-3, 9, 1.9)], r=4.2, h=2.2)
    # ragged fringe over the forehead, kept above the brows so both eyes stay open
    fringe_row(fringe, 'fr', M, c, geo, [-12, -4.5, 3.5, 11.5], [0.80, 0.77, 0.81, 0.78], depth=3.0, w=4.2, front=2.4)
