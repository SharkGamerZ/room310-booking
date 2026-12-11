"""Swept-back hair with a receding hairline: bare temples, a widow's peak, a full back swept over the crown.

A cap follows the skull (1.3 cm off it, bevels concentric with the head's own, 9.5 head units vertical and 8.5
on top). The front hairline is an M: high at the two temples, which stay bare, and dipping to a small peak in the
middle, so the forehead reads as receding. The back is fuller: a soft roll of hair sits on the crown and the
sides are cropped short. The cap and the roll are `hair-crown` (a cap hides them); the cropped sides are always
shown. Channel `main` is the hair, its light tone the roll.
"""

from lib.hairshell import Skull, band, dome, loaf

META = dict(
    id='swept-back-receding', name='Swept back, receding', category='hair', tags=['short', 'swept', 'receding'],
    author='room310', licence='CC0-1.0', layer=1,
    channels={'main': dict(label='Hair', default='#1d1612', family='hair')},
)

# M-shaped front: the peak in the middle (0), the bare temples (40..58 degrees), then the short sides
EDGE = [(0, 0.860), (14, 0.880), (28, 0.925), (42, 0.945), (54, 0.900), (62, 0.760), (72, 0.690),
        (90, 0.650), (110, 0.590), (125, 0.480), (150, 0.340), (180, 0.290)]
LOW = [(64, 0.700), (78, 0.600), (90, 0.540), (120, 0.390), (150, 0.280), (180, 0.240)]
RINGS = (0.0, 0.16, 0.34, 0.54, 0.72, 0.86, 0.95, 0.99)


def build(ctx):
    S = Skull(ctx)
    u, h1, M = S.u, S.h1, ctx.M_head
    hair = ctx.channel('main')
    roll_c = ctx.channel('main', 'l1')
    crown = ctx.part('head', tag='hair-crown')
    shell = ctx.part('head')
    z_top = h1 + 1.8 * u

    def bulge(a, z):
        w = max(0.0, (abs(a) - 90.0) / 90.0)
        return 0.0, 1.8 * w

    dome(crown, 'cap', hair, M, S, lambda a: S.table(EDGE, abs(a)), z_top, gap=1.3, taper=3.0, rings=RINGS,
         bulge=bulge)
    # a soft roll of hair swept back over the crown
    roll = [(6.0 * u, z_top + 1.2, z_top - 2.2 * u, 8.0 * u), (-1.0 * u, z_top + 1.6, z_top - 2.6 * u, 9.6 * u),
            (-8.0 * u, S.top_z(-8.0 * u) + 2.0, S.top_z(-8.0 * u) - 2.4 * u, 9.2 * u)]
    loaf(crown, 'roll', roll_c, M, roll, sides=6)
    band(shell, 'sides', hair, M, S, lambda a: S.table(LOW, abs(a)), lambda a: S.table(EDGE, abs(a)) - 0.2 * u,
         gap=1.1)
