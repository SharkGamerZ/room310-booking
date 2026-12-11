"""Loose dark curly mop: a hollow cap over the whole scalp and big overlapping clumps over it.

Wrapped from `hair_matteo` of the legacy export, body unchanged. The cap hugs the scalp from the hairline up,
so no skin shows between the curls; large low-poly clumps then make the bumpy silhouette on the crown, the
temples, round the ear tops and down to the nape. The cap and the crown clumps are the `hair-crown` sub-mesh
a cap or a beanie hides, the four fringe clumps over the forehead are `hair-fringe` (a headband hides them).
Channel `main` is the hair.
"""

import math

from lib.hair import hair_dome
from lib.legacy_tess import fixed_diagonal

META = dict(
    id='curly-mop', name='Curly mop', category='hair', tags=['medium', 'curls', 'curly', 'mop'],
    author='room310', licence='CC0-1.0', legacy=True, layer=1,
    channels={'main': dict(label='Hair', default='#4d3427', family='hair')},
)

# (x, y, z as fractions of the head, radius, scale x, y, z, rotation in degrees), grouped as in the legacy list
NAPE_AND_BACK = [
    # nape: a bumpy lower edge that reaches the top of the neck
    (-0.34, -0.54, 0.15, 5.2, 1.05, 0.75, 0.92, 15),
    (-0.11, -0.56, 0.14, 5.4, 1.10, 0.75, 0.88, -10),
    (0.12, -0.56, 0.16, 5.3, 1.05, 0.75, 0.90, 10),
    (0.35, -0.54, 0.17, 5.1, 1.05, 0.75, 0.92, -20),
    # lower back
    (-0.38, -0.55, 0.30, 5.8, 1.10, 0.72, 0.95, -15),
    (-0.13, -0.56, 0.29, 5.8, 1.10, 0.72, 0.95, 20),
    (0.14, -0.56, 0.31, 5.7, 1.10, 0.72, 0.95, -20),
    (0.39, -0.55, 0.30, 5.6, 1.10, 0.72, 0.95, 15),
    # middle back, the widest row
    (-0.46, -0.56, 0.45, 7.0, 1.15, 0.74, 1.00, 20),
    (0.00, -0.58, 0.44, 6.8, 1.20, 0.72, 1.00, 0),
    (0.47, -0.56, 0.46, 6.9, 1.15, 0.74, 1.00, -20),
    # upper back
    (-0.36, -0.55, 0.60, 5.8, 1.05, 0.72, 0.98, -25),
    (-0.12, -0.56, 0.62, 5.8, 1.10, 0.72, 0.98, 15),
    (0.14, -0.56, 0.61, 5.7, 1.10, 0.72, 0.98, -15),
    (0.37, -0.55, 0.60, 5.6, 1.05, 0.72, 0.98, 25),
]
CROWN = [
    # back crown
    (-0.26, -0.52, 0.76, 5.4, 1.00, 0.78, 0.95, 20),
    (0.02, -0.54, 0.77, 5.5, 1.05, 0.78, 0.95, -10),
    (0.27, -0.52, 0.75, 5.2, 1.00, 0.78, 0.95, -25),
    (-0.40, -0.34, 0.82, 4.6, 0.95, 0.85, 0.90, 25),
    (0.40, -0.33, 0.81, 4.5, 0.95, 0.85, 0.90, -25),
    (-0.27, -0.46, 0.86, 5.0, 1.00, 0.85, 0.90, 15),
    (0.28, -0.45, 0.85, 5.0, 1.00, 0.85, 0.90, -15),
    # top of the crown, a row of smaller lumps over the dome
    (-0.31, -0.14, 0.99, 4.8, 1.00, 0.95, 0.85, 20),
    (-0.10, -0.17, 1.01, 5.0, 1.05, 0.95, 0.82, 0),
    (0.12, -0.15, 1.00, 4.9, 1.05, 0.95, 0.82, -20),
    (0.32, -0.12, 0.98, 4.7, 1.00, 0.95, 0.85, 25),
    (0.00, -0.02, 1.03, 4.6, 1.10, 0.90, 0.80, 35),
    (0.00, -0.36, 0.96, 5.6, 1.10, 0.85, 0.85, 10),
    (0.00, 0.38, 0.965, 5.4, 1.05, 0.85, 0.85, 35),
    # front crown between fringe and top
    (-0.33, 0.40, 0.90, 5.0, 1.05, 0.80, 0.90, 25),
    (0.34, 0.39, 0.91, 4.9, 1.05, 0.80, 0.90, -25),
]
FRINGE = [
    # uneven curls over the forehead, kept above the brows from the 30 degree room camera
    (-0.36, 0.50, 0.775, 4.6, 0.95, 0.68, 0.95, 15),
    (-0.11, 0.52, 0.800, 4.4, 1.00, 0.68, 0.95, -10),
    (0.13, 0.52, 0.780, 4.5, 0.95, 0.68, 0.95, 20),
    (0.36, 0.50, 0.810, 4.1, 0.95, 0.68, 0.95, -20),
]
SIDES = [
    # temples, one curl hanging by each ear, above the eye line, standing out from the head
    (-0.55, 0.26, 0.69, 5.4, 0.95, 0.95, 1.00, 10),
    (0.55, 0.26, 0.69, 5.4, 0.95, 0.95, 1.00, -10),
    (-0.59, 0.06, 0.62, 5.4, 0.95, 0.95, 1.00, 25),
    (0.59, 0.06, 0.62, 5.4, 0.95, 0.95, 1.00, -25),
    # behind the ears, hair falling to the nape
    (-0.58, -0.32, 0.52, 5.6, 0.95, 0.92, 1.00, -10),
    (0.58, -0.32, 0.52, 5.6, 0.95, 0.92, 1.00, 10),
]


def build(ctx):
    hw, hd, h0, hh, shh = ctx.hw, ctx.hd, ctx.h0, ctx.hh, ctx.shh
    M = ctx.M_head
    head = ctx.part('head')
    crown = ctx.part('head', tag='hair-crown')
    fringe = ctx.part('head', tag='hair-fringe')
    c = ctx.channel('main')
    hair_dome(crown, 'h', M, c, ctx.geo)

    n = 0

    def place(part, table):
        nonlocal n
        for fx, fy, fz, r, sx, sy, sz, rot in table:
            part.lump('curl%d' % n, (hw * fx, hd * fy, h0 + hh * fz), r * shh, c, M=M,
                      scale=(sx, sy, sz), rot=math.radians(rot))
            n += 1

    place(head, NAPE_AND_BACK)
    place(crown, CROWN)
    place(fringe, FRINGE)
    place(head, SIDES)
    fixed_diagonal(ctx)
