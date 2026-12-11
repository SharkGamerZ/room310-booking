"""Medium loose brown curls: a hollow cap over the scalp, big soft clumps over it and rows of curls down the nape.

Wrapped from `hair_vladimiro` of the legacy export, body unchanged. The cap follows the hairline all round
the scalp (high over the forehead, at the ear tops on the sides, low at the nape), then overlapping curl
clusters fill the crown, the sides and the back: bigger curls than Lorenzo's crop, a lower crown and a
shorter back than Matteo's mop. The cap and the crown clumps are the `hair-crown` sub-mesh a cap or a beanie
hides, the five fringe curls over the forehead are `hair-fringe` (a headband hides them). Channel `main` is
the hair.
"""

import math

from lib.hair import rrect_azimuth
from lib.hairclump import cloud
from lib.hairshell import Skull
from lib.legacy_tess import fixed_diagonal

META = dict(
    id='curls-medium', name='Medium curls', category='hair', tags=['medium', 'curls', 'curly'],
    author='room310', licence='CC0-1.0', legacy=True, layer=1,
    channels={'main': dict(label='Hair', default='#7c5638', family='hair')},
)

EDGE = [(0, 0.815), (22.5, 0.80), (45, 0.755), (67.5, 0.665), (90, 0.625), (112.5, 0.46), (135, 0.33),
        (157.5, 0.19), (180, 0.10)]

# (x, y, z as fractions of the head, radius, scale x, y, z, rotation in degrees), grouped as in the legacy list
CROWN = [
    # crown: soft lumps over the dome, taller than Lorenzo but lower than Matteo
    (-0.34, -0.12, 0.985, 4.1, 1.00, 0.95, 0.72, 20),
    (-0.12, -0.16, 1.005, 4.2, 1.05, 0.95, 0.72, 0),
    (0.12, -0.14, 1.000, 4.1, 1.05, 0.95, 0.72, -20),
    (0.34, -0.10, 0.985, 4.0, 1.00, 0.95, 0.72, 25),
    (-0.26, 0.18, 0.985, 4.0, 1.00, 0.92, 0.70, 20),
    (0.27, 0.18, 0.990, 4.0, 1.00, 0.92, 0.70, -20),
    (0.00, 0.22, 1.005, 4.1, 1.03, 0.92, 0.70, 0),
    (0.00, -0.02, 1.025, 4.0, 1.05, 0.90, 0.70, 35),
    (0.00, -0.34, 0.975, 4.2, 1.05, 0.92, 0.72, 10),
    (0.00, 0.37, 0.968, 4.0, 1.03, 0.92, 0.70, 35),
    (-0.30, -0.42, 0.860, 3.9, 0.95, 0.88, 0.82, 20),
    (0.30, -0.42, 0.860, 3.9, 0.95, 0.88, 0.82, -20),
]
FRINGE = [
    # uneven curls resting on the forehead, kept above the brows so both eyes stay open from the room camera
    (-0.36, 0.49, 0.835, 3.3, 0.95, 0.80, 0.62, 15),
    (-0.18, 0.52, 0.812, 3.5, 0.98, 0.76, 0.62, -10),
    (0.00, 0.525, 0.840, 3.6, 1.00, 0.76, 0.62, 5),
    (0.19, 0.52, 0.812, 3.5, 0.98, 0.76, 0.62, 20),
    (0.37, 0.49, 0.835, 3.2, 0.95, 0.80, 0.62, -20),
]
SIDES = [
    # bigger than Lorenzo's, above the ear tops so the ears stay partly visible and the eye line stays open
    (-0.50, 0.16, 0.820, 3.5, 0.92, 0.90, 0.72, 10),
    (0.50, 0.16, 0.820, 3.5, 0.92, 0.90, 0.72, -10),
    (-0.51, -0.16, 0.740, 3.6, 0.88, 0.92, 0.78, 25),
    (0.51, -0.16, 0.740, 3.6, 0.88, 0.92, 0.78, -25),
    (-0.50, -0.34, 0.660, 3.6, 0.86, 0.92, 0.82, -10),
    (0.50, -0.34, 0.660, 3.6, 0.86, 0.92, 0.82, 10),
]


def build(ctx):
    hw, hd, h0, hh, h1, shh = ctx.hw, ctx.hd, ctx.h0, ctx.hh, ctx.h1, ctx.shh
    M = ctx.M_head
    head = ctx.part('head')
    crown = ctx.part('head', tag='hair-crown')
    fringe = ctx.part('head', tag='hair-fringe')
    c = ctx.channel('main')
    u = shh
    z_top = h1 + 1.8 * u
    # round 1211b: the smooth cap under the curls read as a box; a clumped cloud (bumps between the curls, a wavy
    # hairline) fills the gaps instead, and the curls below stand rounder (z scale x1.25)
    S = Skull(ctx)
    cloud(head, crown, "h", c, M, S, lambda a: S.table(EDGE, abs(a)), ax=hw / 2 + 5.8, ay=hd / 2 + 5.4,
          z_top=h1 + 8.0 * u, zc=h0 + 0.76 * hh, n=16, rows=(0.0, 0.2, 0.42, 0.62, 0.8, 0.93, 1.0), amp=2.2,
          wave=1.0, wall=True)

    clumps = [(hw * fx, hd * fy, h0 + hh * fz, r, sx, sy, sz, rot)
              for fx, fy, fz, r, sx, sy, sz, rot in CROWN + FRINGE + SIDES]

    # Vladimiro-only copy of the dome outline, so a curl can be dropped onto the cap at any azimuth and height.
    def hairline(az):
        for k in range(len(EDGE) - 1):
            a0, v0 = EDGE[k]
            a1, v1 = EDGE[k + 1]
            if az <= a1:
                return h0 + hh * (v0 + (v1 - v0) * (az - a0) / (a1 - a0))
        return h0 + hh * EDGE[-1][1]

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
        k = 1.0
        if z > h1:
            q = (z - h1) / (z_top - h1)
            k = (1.0 - q ** 2.6) ** (1.0 / 2.6)
        t = min(1.0, max(0.0, (z - (h1 - 16 * u)) / (16 * u)))
        return (ax + (1.0 + 2.2 * t * t * (3.0 - 2.0 * t)) * u) * k, \
               (ay + (1.0 + 2.2 * t * t * (3.0 - 2.0 * t)) * u) * k

    # Back and sides: rows of overlapping curls in a brick pattern, each column starting just above the
    # hairline. The lowest rows make one continuous, slightly uneven edge: the nape at the back, just above
    # the ears at the sides, never an isolated curl on skin.
    for ring, az in enumerate((108.0, 130.0, 152.0, 172.0, 180.0)):
        sides = (1,) if az >= 180.0 else (-1, 1)
        z0 = hairline(az)
        rows = []
        z = z0 + 0.7 * u
        while z <= h0 + hh * 0.88:
            rows.append(z)
            z += 6.4 * u
        for k, z in enumerate(rows):
            z += ((ring * 2 + k) % 3 - 1) * 0.25 * u
            r = 3.75 + 0.22 * ((ring + k) % 3)
            for side in sides:
                ax, ay = section(z)
                rr = min(11.9 * u, 0.95 * min(ax, ay))
                cx, cy = rrect_azimuth(math.radians(90.0 + side * az), ax, ay, rr)
                clumps.append((cx, cy, z, r, 1.0, 0.94, 0.92, 12.0 * ((ring + 2 * k) % 5) * side))

    crown_count = len(CROWN)
    fringe_end = crown_count + len(FRINGE)
    for i, (x, y, z, r, sx, sy, sz, rot) in enumerate(clumps):
        target = crown if i < crown_count else (fringe if i < fringe_end else head)
        # pushed out onto the cloud, which stands further off the head than the old cap
        # (the crown curls rise with the dome, the fringe comes forward, the side and nape rows step out a little;
        # pushed further they stand off as knobs)
        out = 1.0 if i < crown_count else (1.1 if i < fringe_end else 1.04)
        target.lump('curl%d' % i, (x * out, y * out, h0 + (z - h0) * (1.12 if i < fringe_end else 1.04)), r * u, c, M=M,
                    scale=(sx, sy, min(1.0, sz * 1.25)), rot=math.radians(rot))
    fixed_diagonal(ctx)
