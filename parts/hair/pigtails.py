"""Pigtails: a smooth cap and two short tails tied high at the sides, flicking outward.

The cap follows the skull (1.3 cm off it, concentric bevels) with the hairline over the brows. A tie, a small
round bead in its own colour, sits above each ear; the tail grows out of it, swings out 8 cm from the head and
ends in a point at chin height, clear of the shoulders and the arms. From the front and from behind the two tails
make a wide, symmetric outline. The cap is `hair-crown` (a cap hides it); the tails and ties are always shown.
Channel `main` is the hair, `tie` the bead.
"""

from lib.hairshell import Skull, band, dome, sweep

META = dict(
    id='pigtails', name='Pigtails', category='hair', tags=['medium', 'pigtails', 'tails'],
    author='room310', licence='CC0-1.0', layer=1,
    channels={'main': dict(label='Hair', default='#8a5a2e', family='hair'),
              'tie': dict(label='Ties', default='#d9567a', family='cloth')},
)

EDGE = [(0, 0.830), (30, 0.826), (46, 0.805), (58, 0.730), (70, 0.690),
        (90, 0.650), (115, 0.610), (150, 0.540), (180, 0.520)]
LOW = [(64, 0.700), (80, 0.610), (100, 0.560), (130, 0.480), (180, 0.420)]
RINGS = (0.0, 0.16, 0.34, 0.54, 0.72, 0.86, 0.95, 0.99)


def build(ctx):
    S = Skull(ctx)
    u, h0, hh, h1, M = S.u, S.h0, S.hh, S.h1, ctx.M_head
    hair = ctx.channel('main')
    tip = ctx.channel('main', 'd1')
    tie = ctx.channel('tie')
    crown = ctx.part('head', tag='hair-crown')
    shell = ctx.part('head')

    dome(crown, 'cap', hair, M, S, lambda a: S.table(EDGE, abs(a)), h1 + 1.3 * u, gap=1.3, taper=3.0, rings=RINGS)
    band(shell, 'sides', hair, M, S, lambda a: S.table(LOW, abs(a)), lambda a: S.table(EDGE, abs(a)) - 0.2 * u, gap=1.2)
    reach = S.hw / 2
    for sx in (-1, 1):
        ax, ay = sx * (reach + 1.4), -1.0 * u
        z0 = h0 + 0.64 * hh
        shell.lump('tie%d' % sx, (ax, ay, z0), 2.8 * u, tie, M=M, scale=(0.9, 1.0, 1.0))
        stations = [
            (ax + sx * 0.8, ay, z0 - 0.2, 4.4 * u, 4.2 * u, (0.0, 1.0, 0.0)),
            (ax + sx * 4.4, ay, z0 - 0.09 * hh, 5.4 * u, 4.6 * u, (0.0, 1.0, 0.0)),
            (ax + sx * 7.6, ay, z0 - 0.22 * hh, 4.8 * u, 4.2 * u, (0.0, 1.0, 0.0)),
            (ax + sx * 9.8, ay, z0 - 0.40 * hh, 3.0 * u, 2.6 * u, (0.0, 1.0, 0.0)),
            (ax + sx * 10.6, ay, z0 - 0.50 * hh, 0.8 * u, 0.8 * u, (0.0, 1.0, 0.0)),
        ]
        sweep(shell, 'tail%d' % sx, hair, M, stations, sides=6)
