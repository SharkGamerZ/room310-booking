"""Spiky hair: a close cap and a crown of nine sharp spikes pointing up.

The cap hugs the skull (1.0 cm off it, bevels concentric with the head's own, 9.5 head units vertical and 8.5 on
top) and keeps the forehead bare. Nine four-sided cones stand on it in a three by three grid, the middle row
tallest, so from the room camera the outline is a jagged crest, unlike any other short style. The cap and the
spikes are `hair-crown` (a cap hides them); the cropped sides are always shown. Channel `main` is the hair.
"""

from lib.hairshell import Skull, band, dome

META = dict(
    id='spiky', name='Spiky', category='hair', tags=['short', 'spiky', 'spikes'],
    author='room310', licence='CC0-1.0', layer=1,
    channels={'main': dict(label='Hair', default='#3a2a23', family='hair')},
)

EDGE = [(0, 0.840), (32, 0.836), (46, 0.815), (54, 0.750), (64, 0.695),
        (90, 0.655), (105, 0.615), (120, 0.500), (150, 0.372), (180, 0.336)]
LOW = [(60, 0.750), (75, 0.625), (90, 0.565), (120, 0.400), (150, 0.290), (180, 0.250)]
RINGS = (0.0, 0.18, 0.38, 0.58, 0.76, 0.90, 0.985)


def build(ctx):
    S = Skull(ctx)
    u, h1, M = S.u, S.h1, ctx.M_head
    hair = ctx.channel('main')
    crown = ctx.part('head', tag='hair-crown')
    shell = ctx.part('head')

    dome(crown, 'cap', hair, M, S, lambda a: S.table(EDGE, abs(a)), h1 + 0.8 * u, gap=1.0, taper=2.5, rings=RINGS)
    # spikes: (x, y, height in head units, base radius in head units); the centre ones tallest
    spikes = [(-8, 8, 7.0, 5.2), (0, 9, 8.6, 5.6), (8, 8, 7.0, 5.2),
              (-9, -1, 8.4, 5.6), (0, 0, 10.6, 6.0), (9, -1, 8.4, 5.6),
              (-8, -9, 6.6, 5.2), (0, -10, 8.0, 5.4), (8, -9, 6.6, 5.2)]
    for k, (x, y, h, r) in enumerate(spikes):
        z = S.top_z(y * u) + 0.4 * u - 0.5
        crown.cyl('spike%d' % k, (x * u, y * u, z), r * u, h * u, hair, M=M, seg=5,
                  r2=0.1 * u)
    band(shell, 'nape', hair, M, S, lambda a: S.table(LOW, abs(a)), lambda a: S.table(EDGE, abs(a)) - 0.2 * u, gap=0.9)
