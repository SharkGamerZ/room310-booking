"""Quiff: a tuft at the front that rises from the hairline and curls forward over the forehead.

The head stays almost bare: a thin cap follows the skull (0.9 cm off it, bevels concentric with the
head's own, 9.5 head units vertical and 8.5 on top) and keeps the top low. The only volume is one
swept tuft at the front, a soft mass that climbs from the crown, peaks above the forehead and curls
forward and down at its tip, overhanging the face by about 6 cm. The cap and the back of the tuft are
`hair-crown`, the curled tip over the forehead is `hair-crown` too (a cap hides it, it must not poke through the cap). Channel `main` is the hair; the
sides are cropped with a lighter, shorter band.
"""

from lib.hairshell import Skull, dome, band, loaf

META = dict(
    id='quiff', name='Quiff', category='hair', tags=['short', 'quiff', 'lift'],
    author='room310', licence='CC0-1.0', layer=1,
    channels={'main': dict(label='Hair', default='#4a3426', family='hair')},
)

EDGE = [(0, 0.830), (32, 0.826), (46, 0.808), (54, 0.744), (64, 0.690),
        (90, 0.652), (105, 0.616), (120, 0.500), (150, 0.372), (180, 0.336)]
LOW = [(60, 0.740), (75, 0.620), (90, 0.560), (120, 0.400), (150, 0.290), (180, 0.250)]
RINGS = (0.0, 0.18, 0.38, 0.58, 0.76, 0.90, 0.985)


def build(ctx):
    S = Skull(ctx)
    u, h1, M = S.u, S.h1, ctx.M_head
    hair = ctx.channel('main')
    sides = ctx.channel('main', 'l1')
    crown = ctx.part('head', tag='hair-crown')
    fringe = ctx.part('head', tag='hair-crown')   # the front lock hides under a cap too, it must not poke through it
    shell = ctx.part('head')

    # a low, tight cap: the head keeps its round top
    dome(crown, 'cap', hair, M, S, lambda a: S.table(EDGE, abs(a)), h1 + 0.5 * u, gap=0.9,
         taper=2.5, rings=RINGS)

    # the tuft: tall ellipses centred about the head line, so from the front it is a rounded wave
    # that grows out of the crown (not a flat plate). Stations: (y, z_top, z_centre, half width), all
    # in head units over the head line. It peaks over the forehead and the tip curls forward and down.
    def stations(rows):
        return [(y * u, h1 + top * u, h1 + 2 * zc * u - top * u, w * u) for y, top, zc, w in rows]

    back = stations([(3.0, 1.4, -2.0, 7.0), (8.0, 4.6, -3.0, 11.0), (12.5, 7.0, -3.0, 13.0),
                     (16.5, 7.8, -3.0, 13.2)])
    tip = stations([(16.5, 7.8, -3.0, 13.2), (20.5, 6.8, -2.0, 11.4), (22.6, 4.2, -1.0, 8.4)])
    loaf(crown, 'tuft', hair, M, back, sides=10)
    loaf(fringe, 'curl', hair, M, tip, sides=10)

    # cropped sides under the cap
    band(shell, 'nape', sides, M, S, lambda a: S.table(LOW, abs(a)),
         lambda a: S.table(EDGE, abs(a)) - 0.2 * u, gap=0.7)
