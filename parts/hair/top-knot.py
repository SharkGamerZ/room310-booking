"""Top knot: all the hair combed up into one big bun on the top of the head.

A round cap (`hairc.bowl`, 2 cm off the skull) with strands that run from every side up to the crown, a short
ragged nape, and one big bun wound as a spiral (`hairclump.coil`) on the middle of the crown, held by a tie in its
own colour. From every room direction the bun stands up out of the head outline, a silhouette no other style has
(`twin-buns` has two smaller buns to the sides, `swept-back-bun` one at the back). The cap and the bun are
`hair-crown` (a cap hides them); the nape is always shown. Channel `main` is the hair, `tie` the band.
"""

from lib.hairc import Bowl, bowl
from lib.hairclump import coil, ridges, strand_curtain
from lib.hairshell import Skull

META = dict(
    id='top-knot', name='Top knot', category='hair', tags=['bun', 'updo', 'top-knot'],
    author='room310', licence='CC0-1.0', layer=1,
    channels={'main': dict(label='Hair', default='#4a3225', family='hair'),
              'tie': dict(label='Tie', default='#2b2523', family='cloth')},
)

EDGE = [(0, 0.850), (30, 0.846), (46, 0.815), (58, 0.740), (70, 0.690),
        (90, 0.650), (115, 0.600), (150, 0.500), (180, 0.470)]
LOW = [(62, 0.720), (80, 0.610), (100, 0.550), (130, 0.440), (180, 0.370)]


def build(ctx):
    S = Skull(ctx)
    u, h0, hh, h1, M = S.u, S.h0, S.hh, S.h1, ctx.M_head
    hair = ctx.channel('main')
    dark = ctx.channel('main', 'd1')
    tie = ctx.channel('tie')
    crown = ctx.part('head', tag='hair-crown')
    shell = ctx.part('head')

    B = Bowl(S, h1 + 1.8 * u, gap=2.0, p=2.3, z_round=h0 + 0.6 * hh, vpow=2.0, clear=1.2)
    bowl(crown, 'cap', hair, M, B, lambda a: S.table(EDGE, abs(a)), n=20,
         bulge=ridges(20, 1.6, h0 + 0.5 * hh, B.z_top))
    strand_curtain(shell, 'nape', hair, M, S, lambda a: S.table(LOW, a), lambda a: S.table(EDGE, a) - 0.2 * u,
                   2.0, 2.6, d0=60.0, na=18, rows=3, ridge=1.6, tooth=2.2, p=2.3)
    x, y = 0.0, -1.5 * u
    z = B.height(x, y)
    crown.cyl('tie', (x, y, z - 1.2 * u), 5.0 * u, 2.6 * u, tie, M=M, seg=8)
    # the knot stays within 16 cm of the head top (the headwear band of check_parts.py)
    coil(crown, 'bun', hair, M, (x, y, z + 1.4 * u), 8.0 * u, 6.4 * u, turns=1.9, stations=12, sides=6,
         thick=4.6 * u, axis_tilt=(0.0, -0.8 * u))
    crown.lump('knot', (x, y - 0.8 * u, z + 8.6 * u), 1.7 * u, dark, M=M)
