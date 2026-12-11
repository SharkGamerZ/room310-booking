"""Short dark hair: a rounded cap tight over the ears and the nape, with a little wavy volume on top.

Wrapped from `hair_andrea` of the legacy export, body unchanged (Andrea's current cut). Nothing hangs below the
ear tops at the sides and the neck stays bare at the back. Eight low clumps sit over the crown and along the
front hairline, never a quiff or a fringe on the forehead. The cap stays with the head node (it is the hair
that shows under any hat), the six crown clumps are the `hair-crown` sub-mesh a cap or a beanie hides, the two
front waves are `hair-fringe` (a headband hides them). Channel `main` is the hair.
"""

import math

from lib.hair import hair_dome
from lib.legacy_tess import fixed_diagonal

META = dict(
    id='short-dark', name='Short dark hair', category='hair', tags=['short', 'wavy', 'dark'],
    author='room310', licence='CC0-1.0', legacy=True, layer=1,
    channels={'main': dict(label='Hair', default='#241a14', family='hair')},
)

# (x, y, z as fractions of the head, radius, scale x, y, z, rotation in degrees): the two front waves, then the crown
FRINGE = [
    (-0.22, 0.30, 0.93, 3.6, 1.30, 0.80, 1.05, 18),
    (0.20, 0.32, 0.94, 3.6, 1.30, 0.80, 1.05, -14),
]
CROWN = [
    (-0.32, -0.06, 1.01, 3.8, 1.05, 1.00, 1.00, 10),
    (0.30, -0.04, 1.02, 3.8, 1.05, 1.00, 1.00, -10),
    (0.00, 0.10, 1.04, 3.8, 1.20, 1.00, 1.10, 0),
    (-0.16, -0.36, 0.99, 3.8, 1.15, 0.90, 1.00, -8),
    (0.18, -0.36, 0.99, 3.8, 1.15, 0.90, 1.00, 8),
    (0.00, -0.16, 1.06, 3.4, 1.10, 0.90, 1.10, 0),
]


def build(ctx):
    hw, hd, h0, hh = ctx.hw, ctx.hd, ctx.h0, ctx.hh
    M = ctx.M_head
    c = ctx.channel('main')
    head = ctx.part('head')
    crown = ctx.part('head', tag='hair-crown')
    fringe = ctx.part('head', tag='hair-fringe')
    u = ctx.shh
    hair_dome(head, 'h', M, c, ctx.geo, top=4.2, taper=2.2,
              rings=(0.0, 0.18, 0.38, 0.58, 0.76, 0.90, 0.98),
              edge=[(0, 0.81), (22.5, 0.80), (45, 0.74), (67.5, 0.57),
                    (90, 0.50), (112.5, 0.42), (135, 0.33), (157.5, 0.27),
                    (180, 0.25)], sides=18)
    for part, table, first in ((fringe, FRINGE, 0), (crown, CROWN, len(FRINGE))):
        for i, (fx, fy, fz, r, scx, scy, scz, rot) in enumerate(table):
            part.lump('curl%d' % (first + i), (hw * fx, hd * fy, h0 + hh * fz), r * u, c, M=M,
                      scale=(scx, scy, scz), rot=math.radians(rot))
    fixed_diagonal(ctx)
