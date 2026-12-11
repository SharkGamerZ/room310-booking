"""Side part: a visible part line and a broad sweep that runs diagonally across the forehead.

The cap follows the skull (1.4 cm off it, bevels concentric with the head's own, 9.5 head units
vertical and 8.5 on top) and is fuller on the sweep side. The front edge is one diagonal: the
hairline sits high on the part side (forehead bare) and slides down to the temple on the other side,
where a thick swept lock hangs along it. A thin darker groove runs back from the high end of the
edge, the part. The swept lock, the cap and the part line are all `hair-crown` (a cap hides the lock, it must not poke through it). Channel
`main` is the hair, its dark tone the part, its light tone the cropped sides.
"""

import math

from lib.hairshell import Skull, dome, band, sweep

META = dict(
    id='side-part', name='Side part', category='hair', tags=['short', 'parted', 'swept'],
    author='room310', licence='CC0-1.0', layer=1,
    channels={'main': dict(label='Hair', default='#3b2a20', family='hair')},
)

# hairline height (fraction of the head) by SIGNED azimuth: high on the part side (negative),
# a straight diagonal down across the front to the temple on the sweep side (positive)
DIAG = [(-64, 0.725), (-48, 0.880), (-30, 0.935), (0, 0.860), (22, 0.790), (40, 0.742),
        (54, 0.724), (64, 0.704)]
EDGE = [(0, 0.860), (32, 0.846), (46, 0.828), (54, 0.760), (64, 0.704),
        (90, 0.664), (105, 0.624), (120, 0.500), (150, 0.372), (180, 0.334)]
LOW = [(60, 0.780), (75, 0.634), (90, 0.574), (120, 0.400), (150, 0.293), (180, 0.248)]
RINGS = (0.0, 0.16, 0.34, 0.54, 0.72, 0.86, 0.95, 0.99)


def build(ctx):
    S = Skull(ctx)
    u, h0, hh, h1, M = S.u, S.h0, S.hh, S.h1, ctx.M_head
    hair = ctx.channel('main')
    part_c = ctx.channel('main', 'd1')
    sides = ctx.channel('main', 'l1')
    sheen = sides
    crown = ctx.part('head', tag='hair-crown')
    fringe = ctx.part('head', tag='hair-crown')   # the front lock hides under a cap too, it must not poke through it
    shell = ctx.part('head')
    z_top = h1 + 2.2 * u
    gap = 1.4

    def hairline(s):
        if abs(s) >= 64.0:
            return S.table(EDGE, abs(s))
        for k in range(len(DIAG) - 1):
            a0, v0 = DIAG[k]
            a1, v1 = DIAG[k + 1]
            if s <= a1:
                return h0 + hh * (v0 + (v1 - v0) * (s - a0) / (a1 - a0))
        return h0 + hh * DIAG[-1][1]

    def bulge(s, z):
        # fuller on the sweep side (positive azimuth)
        dz = (z - (h1 + 0.2 * u)) / (2.9 * u)
        dd = (s - 40.0) / 46.0
        w = math.exp(-dz * dz - dd * dd)
        return 0.8 * w, 1.5 * w

    dome(crown, 'cap', hair, M, S, hairline, z_top, gap=gap, taper=2.6, rings=RINGS, bulge=bulge)

    # the part: a thin groove from the high end of the edge back over the crown
    ang = -24.0
    th0 = S.th(ang)
    zp0, zp1 = hairline(ang), h1 - 1.5 * u
    verts, faces = [], []
    npr = 8
    for k in range(npr):
        z = zp0 + (zp1 - zp0) * k / (npr - 1)
        for dth, g in ((-0.085, gap + 0.1), (0.0, gap - 0.6), (0.085, gap + 0.1)):
            x, y = S.surf(th0 + dth, z, g, z_top, 2.6)
            verts.append((x, y, z))
    for k in range(npr - 1):
        for col in range(2):
            faces.append((k * 3 + col, (k + 1) * 3 + col, (k + 1) * 3 + col + 1, k * 3 + col + 1))
    crown.mesh('part', verts, faces, part_c, M=M)

    # the swept lock along the diagonal edge, thicker towards the temple
    stations = []
    for s, w in ((-14.0, 1.5), (-2.0, 2.2), (10.0, 2.9), (22.0, 3.2), (32.0, 2.6)):
        z = hairline(s) + 0.2 * u
        x, y = S.surf(S.th(s), z, gap + 0.9, z_top, 2.6, *bulge(s, z))
        stations.append((x, y, z, w * u, 1.5 * u, (0.0, 0.0, 1.0)))
    sweep(fringe, 'sweep', sheen, M, stations, sides=6)

    # cropped sides and nape under the cap, following the diagonal
    band(shell, 'nape', sides, M, S, lambda a: S.table(LOW, abs(a)),
         lambda a: hairline(a) - 0.2 * u, gap=1.2)
