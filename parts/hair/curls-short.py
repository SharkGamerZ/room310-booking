"""Short, tight, dark curls: a hollow cap over the scalp and small overlapping curls over it.

Wrapped from `hair_lorenzo` of the legacy export, body unchanged. A cap follows the hairline all
round the scalp (ear tops and the nape stay skin), then small ellipsoids make a close crop: a low
crown, short sides and a fringe of little curls over the forehead, about half the height of a big
mop. The cap and the crown curls are the `hair-crown` sub-mesh a cap or a beanie hides, the four
fringe curls are `hair-fringe` (a headband hides them). Channel `main` is the hair.
"""

import math

from lib.hair import hair_dome, rrect_azimuth
from lib.legacy_tess import fixed_diagonal

META = dict(
    id='curls-short', name='Short curls', category='hair', tags=['short', 'curls', 'curly'],
    author='room310', licence='CC0-1.0', legacy=True, layer=1,
    channels={'main': dict(label='Hair', default='#3a2a23', family='hair')},
)

# (x, y, z as fractions of the head, radius, scale x, y, z, rotation in degrees)
CROWN = [
    (-0.32, -0.13, 0.99, 3.5, 1.00, 0.94, 1.10, 20),
    (-0.11, -0.15, 1.01, 3.6, 1.00, 0.94, 1.20, 0),
    (0.12, -0.14, 1.00, 3.5, 1.00, 0.94, 1.12, -20),
    (0.33, -0.11, 0.99, 3.4, 1.00, 0.94, 1.08, 25),
    (-0.28, 0.19, 0.99, 3.4, 1.00, 0.94, 1.10, 20),
    (0.28, 0.19, 0.99, 3.4, 1.00, 0.94, 1.10, -20),
    (0.00, 0.20, 1.01, 3.5, 1.00, 0.94, 1.16, 0),
    (0.00, -0.02, 1.03, 3.4, 1.05, 0.92, 1.30, 35),
    (0.00, -0.35, 0.97, 3.6, 1.05, 0.92, 1.10, 10),
    (0.00, -0.22, 1.02, 3.5, 1.00, 0.92, 1.18, 10),
    (0.00, 0.36, 0.97, 3.5, 1.05, 0.92, 1.10, 35),
]
FRINGE = [
    (-0.35, 0.49, 0.79, 3.0, 0.95, 0.88, 0.62, 15),
    (-0.12, 0.51, 0.82, 2.9, 0.95, 0.88, 0.62, -10),
    (0.13, 0.51, 0.80, 2.9, 0.95, 0.88, 0.62, 20),
    (0.36, 0.49, 0.81, 2.8, 0.95, 0.88, 0.62, -20),
]
SIDES = [
    (-0.50, 0.16, 0.86, 3.3, 0.95, 0.90, 0.58, 10),
    (0.50, 0.16, 0.86, 3.3, 0.95, 0.90, 0.58, -10),
    (-0.50, -0.15, 0.78, 3.3, 0.95, 0.90, 0.58, 25),
    (0.50, -0.15, 0.78, 3.3, 0.95, 0.90, 0.58, -25),
    (-0.50, 0.22, 0.74, 3.5, 0.95, 0.90, 0.60, 10),
    (0.50, 0.22, 0.74, 3.5, 0.95, 0.90, 0.60, -10),
    (-0.50, -0.08, 0.66, 3.4, 0.95, 0.90, 0.56, 25),
    (0.50, -0.08, 0.66, 3.4, 0.95, 0.90, 0.56, -25),
    (-0.50, 0.02, 0.80, 3.4, 0.95, 0.92, 0.60, -15),
    (0.50, 0.02, 0.80, 3.4, 0.95, 0.92, 0.60, 15),
]
EDGE = [(0, 0.82), (22.5, 0.80), (45, 0.76), (67.5, 0.66), (90, 0.64), (112.5, 0.46), (135, 0.34),
        (157.5, 0.20), (180, 0.12)]


def build(ctx):
    hw, hd, h0, hh, h1, shh = ctx.hw, ctx.hd, ctx.h0, ctx.hh, ctx.h1, ctx.shh
    M = ctx.M_head
    head = ctx.part('head')
    crown = ctx.part('head', tag='hair-crown')
    fringe = ctx.part('head', tag='hair-fringe')
    c = ctx.channel('main')
    z_top = h1 + 0.7 * shh
    hair_dome(crown, 'h', M, c, ctx.geo, top=0.7, rings=(0.0, 0.30, 0.55, 0.75, 0.90, 0.97))

    def place(part, table, first):
        for i, (fx, fy, fz, r, sx, sy, sz, rot) in enumerate(table):
            part.lump('curl%d' % (first + i), (hw * fx, hd * fy, h0 + hh * fz), r * shh, c, M=M,
                      scale=(sx, sy, sz), rot=math.radians(rot))

    # round 1211b: the crown curls stand a little higher and the fringe curls are round, not flattened, so the
    # front edge breaks into curls instead of a straight brim
    place(crown, [(fx, fy, fz + 0.025, r, sx, sy, sz * 1.1, rot) for fx, fy, fz, r, sx, sy, sz, rot in CROWN], 0)
    place(fringe, [(fx, fy + 0.02, fz + (0.02 if i % 2 else -0.015), r * 1.1, sx, sy, 1.0, rot)
                   for i, (fx, fy, fz, r, sx, sy, sz, rot) in enumerate(FRINGE)], len(CROWN))
    place(head, SIDES, len(CROWN) + len(FRINGE))

    def hairline(az):
        for k in range(len(EDGE) - 1):
            a0, v0 = EDGE[k]
            a1, v1 = EDGE[k + 1]
            if az <= a1:
                return h0 + hh * (v0 + (v1 - v0) * (az - a0) / (a1 - a0))
        return h0 + hh * EDGE[-1][1]

    def section(z):
        ax, ay = hw / 2, hd / 2
        if z > h1 - 8.5 * shh:
            q = min(1.0, (z - (h1 - 8.5 * shh)) / (8.5 * shh))
            inset = 8.5 * shh * (1.0 - math.sqrt(max(0.0, 1.0 - q * q)))
            ax -= inset
            ay -= inset
        if z < h0 + 8.0 * shh:
            q = min(1.0, (h0 + 8.0 * shh - z) / (8.0 * shh))
            inset = 8.0 * shh * (1.0 - math.sqrt(max(0.0, 1.0 - q * q)))
            ax -= inset
            ay -= inset
        k = 1.0
        if z > h1:
            q = (z - h1) / (z_top - h1)
            k = (1.0 - q ** 2.6) ** (1.0 / 2.6)
        t = min(1.0, max(0.0, (z - (h1 - 16 * shh)) / (16 * shh)))
        return ((ax + (1.0 + 2.2 * t * t * (3.0 - 2.0 * t)) * shh) * k,
                (ay + (1.0 + 2.2 * t * t * (3.0 - 2.0 * t)) * shh) * k)

    # back and sides: rows of the same curl in a brick pattern over the back of the cap. Each column
    # starts just above the hairline; the field starts behind the ear on purpose, a curl in front of
    # it would cover the far eye in the room's diagonal views. 0 deg faces the front, 180 the nape.
    n = len(CROWN) + len(FRINGE) + len(SIDES)
    for ring, az in enumerate((114.0, 132.0, 150.0, 168.0, 180.0)):
        sides = (1,) if az >= 180.0 else (-1, 1)
        z0 = hairline(az)
        rows = []
        z = z0 + 0.6 * shh
        while z <= h0 + hh * 0.895:
            rows.append(z)
            z += 5.0 * shh
        # the two front-back rings run under the crown curls: drop their topmost row
        if az in (114.0, 132.0) and len(rows) > 3:
            rows = rows[:-1]
        for k, z in enumerate(rows):
            z += ((ring * 2 + k) % 3 - 1) * 0.25 * shh
            r = 3.05 + 0.25 * ((ring + k) % 3)
            for side in sides:
                ax, ay = section(z)
                rr = min(11.9 * shh, 0.95 * min(ax, ay))
                cx, cy = rrect_azimuth(math.radians(90.0 + side * az), ax, ay, rr)
                head.lump('curl%d' % n, (cx, cy, z), r * shh, c, M=M, scale=(1.0, 0.95, 0.88),
                          rot=math.radians(12.0 * ((ring + 2 * k) % 5) * side))
                n += 1
    fixed_diagonal(ctx)
