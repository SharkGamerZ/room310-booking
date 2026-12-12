"""Buns with bows: a round cap with a centre parting, two coiled buns high on the crown, and a big ribbon bow
tied round the foot of each bun with two ribbon tails hanging down.

Like `twin-buns` underneath, but the ribbon makes the buns the point: the bows are wide flat wings 26 cm across in a
second colour, so they read at room size from the front and the back. The cap, the parting, the buns and the bows
are `hair-crown` (a cap hides them). Channels: `main` the hair, `ribbon` the bows, `shade` the parting.
"""

from lib.hairc import Bowl, bowl, part_line, rope
from lib.hairclump import coil, ridges, strand_curtain
from lib.hairshell import Skull

META = dict(
    id='fun-bun-bows', name='Buns with bows', category='hair', tags=['bun', 'buns', 'bows', 'ribbon', 'fun'],
    author='room310', licence='CC0-1.0', layer=1,
    channels={'main': dict(label='Hair', default='#3a2a23', family='hair'),
              'ribbon': dict(label='Ribbons', default='#e8508f', family='cloth'),
              'shade': dict(label='Parting', default='#e8b592', family='skin')},
)

EDGE = [(0, 0.880), (30, 0.876), (46, 0.850), (56, 0.780), (66, 0.710),
        (90, 0.660), (110, 0.610), (125, 0.500), (150, 0.380), (180, 0.340)]
LOW = [(62, 0.760), (76, 0.630), (90, 0.570), (120, 0.400), (150, 0.290), (180, 0.250)]


def build(ctx):
    S = Skull(ctx)
    u, h0, hh, h1, M = S.u, S.h0, S.hh, S.h1, ctx.M_head
    hair = ctx.channel('main')
    dark = ctx.channel('main', 'd1')
    ribbon = ctx.channel('ribbon')
    crown = ctx.part('head', tag='hair-crown')
    shell = ctx.part('head')
    B = Bowl(S, h1 + 2.4 * u, gap=3.2, p=2.4, z_round=h0 + 0.5 * hh, vpow=1.9, clear=1.3)
    bowl(crown, 'cap', hair, M, B, lambda a: S.table(EDGE, abs(a)), n=16, rings=(0.0, 0.3, 0.6, 0.85, 0.97),
         bulge=ridges(16, 1.5, h0 + 0.5 * hh, B.z_top, phase=1))
    part_line(crown, 'parting', 'ch:shade:s1', M, B, S.table(EDGE, 0.0) + 0.5, S.table(EDGE, 180.0) + 2.0, width=2.6, steps=3)
    strand_curtain(shell, 'sides', hair, M, S, lambda a: S.table(LOW, a), lambda a: S.table(EDGE, a) - 0.2 * u,
                   3.2, 3.4, d0=60.0, na=12, rows=3, ridge=1.6, tooth=2.0, p=2.4)
    for sx in (-1, 1):
        x, y = sx * 13.5 * u, -2.0 * u
        z = B.height(x, y) - 1.5 * u
        coil(crown, 'bun%d' % sx, hair, M, (x, y, z + 3.0 * u), 6.0 * u, 7.0 * u, turns=1.5, stations=8, sides=5,
             thick=4.2 * u, axis_tilt=(sx * 0.8 * u, -0.4 * u))
        # the bow at the foot of the bun, facing front: two big wings, a knot and two tails
        zb = z + 4.4 * u
        yb = y + 6.2 * u
        for wing in (-1, 1):
            tri = [(x + wing * 1.2, zb), (x + wing * 13.0, zb + 8.0), (x + wing * 13.0, zb - 8.0)]
            crown.prism('wing%d%d' % (sx, wing), tri, yb - 1.0, yb + 1.0, ribbon, M=M)
        crown.box('bow-knot%d' % sx, (x - 2.3, yb - 1.4, zb - 2.6), (x + 2.3, yb + 1.6, zb + 2.6), ribbon, M=M)
        for tail in (-1, 1):
            rope(crown, 'tail%d%d' % (sx, tail), ribbon, M,
                 [(x + tail * 1.5, yb, zb - 2.0), (x + tail * 5.0, yb - 0.4, zb - 10.0), (x + tail * 7.5, yb - 1.0, zb - 18.0)],
                 [2.0, 1.8, 0.6], sides=4, flat=0.5)
