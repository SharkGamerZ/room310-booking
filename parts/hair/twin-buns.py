"""Twin buns: a tight smooth cap and two round buns piled on top of the head.

The cap hugs the skull (1.0 cm off it, concentric bevels), hairline high over the forehead so the face is open. Two
round buns, 12 cm across, sit on the crown to either side of the middle, each held by a small tie in its own
colour. From the front the two bumps stand clear of the head like ears on top, from the side they overlap into one:
a silhouette no other style has. The cap and the buns are `hair-crown` (a cap hides them); the cropped sides are
always shown. Channel `main` is the hair, `tie` the bands.
"""

from lib.hairshell import Skull, band, dome

META = dict(
    id='twin-buns', name='Twin buns', category='hair', tags=['bun', 'buns', 'updo'],
    author='room310', licence='CC0-1.0', layer=1,
    channels={'main': dict(label='Hair', default='#3a2a23', family='hair'),
              'tie': dict(label='Ties', default='#e0b24a', family='cloth')},
)

EDGE = [(0, 0.880), (30, 0.876), (46, 0.850), (56, 0.780), (66, 0.710),
        (90, 0.660), (110, 0.610), (125, 0.500), (150, 0.380), (180, 0.340)]
LOW = [(62, 0.760), (76, 0.630), (90, 0.570), (120, 0.400), (150, 0.290), (180, 0.250)]
RINGS = (0.0, 0.18, 0.38, 0.58, 0.76, 0.90, 0.985)


def build(ctx):
    S = Skull(ctx)
    u, h1, M = S.u, S.h1, ctx.M_head
    hair = ctx.channel('main')
    dark = ctx.channel('main', 'd1')
    tie = ctx.channel('tie')
    crown = ctx.part('head', tag='hair-crown')
    shell = ctx.part('head')

    dome(crown, 'cap', hair, M, S, lambda a: S.table(EDGE, abs(a)), h1 + 0.8 * u, gap=1.0, taper=2.6, rings=RINGS)
    band(shell, 'sides', hair, M, S, lambda a: S.table(LOW, abs(a)), lambda a: S.table(EDGE, abs(a)) - 0.2 * u, gap=0.9)
    for sx in (-1, 1):
        x = sx * 11.0 * u
        z = h1 + 1.0 * u
        crown.cyl('tie%d' % sx, (x, -1.0 * u, z - 0.6), 4.6 * u, 2.0 * u, tie, M=M, seg=8)
        crown.lump('bun%d' % sx, (x, -1.0 * u, z + 4.4 * u), 6.0 * u, hair, M=M, scale=(1.0, 1.0, 0.92))
        crown.lump('knot%d' % sx, (x + sx * 1.2 * u, -1.0 * u, z + 8.6 * u), 1.9 * u, dark, M=M)
