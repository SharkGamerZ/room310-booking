"""Pompadour: a big rounded roll over the whole top front, swept back. The tallest hair of the set.

A close cap follows the skull (1.4 cm off it, bevels concentric with the head's own, 9.5 head units
vertical and 8.5 on top). On it sits one broad loaf of hair nearly as wide as the head: it leans
forward over the hairline, rises about 12 head units (15 cm) over the head line at its crest and rolls back
and down behind the crown, so the front silhouette climbs well above the head. A darker groove along the
crest follows the roll. The roll and the cap are `hair-crown`; the front lip over the hairline is
`hair-crown` too (a cap hides it). Channel `main` is the hair, its dark tone the groove.
"""

from lib.hairshell import Skull, dome, band, loaf

META = dict(
    id='pompadour', name='Pompadour', category='hair', tags=['tall', 'pompadour', 'swept'],
    author='room310', licence='CC0-1.0', layer=1,
    channels={'main': dict(label='Hair', default='#2c211b', family='hair')},
)

EDGE = [(0, 0.850), (32, 0.846), (46, 0.826), (54, 0.760), (64, 0.704),
        (90, 0.660), (105, 0.620), (120, 0.500), (150, 0.372), (180, 0.334)]
LOW = [(60, 0.760), (75, 0.630), (90, 0.570), (120, 0.400), (150, 0.290), (180, 0.250)]
RINGS = (0.0, 0.18, 0.38, 0.58, 0.76, 0.90, 0.985)


def build(ctx):
    S = Skull(ctx)
    u, h1, M = S.u, S.h1, ctx.M_head
    hair = ctx.channel('main')
    groove = ctx.channel('main', 'd1')
    sides = ctx.channel('main', 'l1')
    crown = ctx.part('head', tag='hair-crown')
    fringe = ctx.part('head', tag='hair-crown')   # the front lock hides under a cap too, it must not poke through it
    shell = ctx.part('head')

    dome(crown, 'cap', hair, M, S, lambda a: S.table(EDGE, abs(a)), h1 + 1.6 * u, gap=1.4,
         taper=2.5, rings=RINGS)

    # the roll: a tall dome of hair, widest low on the head and narrowing to a rounded crest (each
    # station is a tall ellipse centred about the head line, so the front silhouette is a dome, not a
    # box). Stations: (y, z_top, z_centre, half width). The front lip leans over the hairline.
    def stations(rows):
        return [(y * u, h1 + top * u, h1 + 2 * zc * u - top * u, w * u) for y, top, zc, w in rows]

    lip = stations([(15.8, -3.2, -5.2, 12.4), (18.2, 2.0, -5.0, 13.8)])
    roll = stations([(18.2, 2.0, -5.0, 13.8), (16.4, 9.0, -4.0, 14.6), (11.0, 12.4, -4.0, 15.0),
                     (3.0, 12.0, -4.0, 15.0), (-4.5, 10.0, -4.0, 14.6), (-10.5, 6.4, -4.2, 13.2),
                     (-15.5, 2.5, -5.0, 11.0)])
    loaf(fringe, 'lip', hair, M, lip, sides=10)
    loaf(crown, 'roll', hair, M, roll, sides=10)
    # the groove along the crest, a slim darker ridge just proud of the roll's top
    ridge = [(y, zt + 0.45, zt - 1.3, 1.0 * u) for y, zt, zb, w in roll[2:6]]
    loaf(crown, 'groove', groove, M, ridge, sides=4)

    # short sides under the cap
    band(shell, 'nape', sides, M, S, lambda a: S.table(LOW, abs(a)),
         lambda a: S.table(EDGE, abs(a)) - 0.2 * u, gap=1.2)
