"""Twin buns (space buns): a round cap with a centre parting and two coiled buns high on the crown.

The cap is a round `hairc.bowl` (3.2 cm off the skull, domed from mid-head up), hairline high over the forehead so
the face is open, strands combed up towards the buns. A scalp-coloured parting runs from the brow over the crown
down to the nape and splits the back into two halves. Two buns wound as spirals (`hairclump.coil`), 16 cm across,
sit wide and a little back on the crown, each on a tie in its own colour: from the front they stand clear of the
head like ears on top, from the side they overlap into one. The cap, the parting and the buns are `hair-crown` (a
cap hides them); the cropped sides are always shown. Channels: `main` the hair, `tie` the bands, `shade` the parting.
Round 1212 (W13) rework: the back read as a box (straight walls under a flat top, one flat dark wall).
"""

from lib.hairc import Bowl, bowl, part_line
from lib.hairclump import coil, ridges, strand_curtain
from lib.hairshell import Skull

META = dict(
    id='twin-buns', name='Twin buns', category='hair', tags=['bun', 'buns', 'updo', 'space-buns'],
    author='room310', licence='CC0-1.0', layer=1,
    channels={'main': dict(label='Hair', default='#3a2a23', family='hair'),
              'tie': dict(label='Ties', default='#e0b24a', family='cloth'),
              'shade': dict(label='Parting', default='#e8b592', family='skin')},
)

EDGE = [(0, 0.880), (30, 0.876), (46, 0.850), (56, 0.780), (66, 0.710),
        (90, 0.660), (110, 0.610), (125, 0.500), (150, 0.380), (180, 0.340)]
LOW = [(62, 0.760), (76, 0.630), (90, 0.570), (120, 0.400), (150, 0.290), (180, 0.250)]


def build(ctx):
    S = Skull(ctx)
    u, h0, hh, h1, M = S.u, S.h0, S.hh, S.h1, ctx.M_head
    hair = ctx.channel('main')
    dark = ctx.channel('main', 'd1')
    tie = ctx.channel('tie')
    crown = ctx.part('head', tag='hair-crown')
    shell = ctx.part('head')

    # round 1212 (W13): the back read as a box (straight walls under a flat top). The cap is now a `bowl`: round
    # in plan and domed from mid-head up, strands combed up towards the buns, and a dark centre parting runs from
    # the brow over the crown down the back, so the back of the head shows two halves, not one flat wall.
    B = Bowl(S, h1 + 2.4 * u, gap=3.2, p=2.4, z_round=h0 + 0.5 * hh, vpow=1.9, clear=1.3)
    bowl(crown, 'cap', hair, M, B, lambda a: S.table(EDGE, abs(a)), n=20, rings=(0.0, 0.2, 0.42, 0.64, 0.82, 0.96),
         bulge=ridges(20, 1.5, h0 + 0.5 * hh, B.z_top, phase=1))
    # the parting shows the scalp (the skin mixed toward the hair colour), from the brow down to the nape
    part_line(crown, 'parting', 'ch:shade:s1', M, B, S.table(EDGE, 0.0) + 0.5, S.table(EDGE, 180.0) + 2.0,
              width=2.6, steps=4)
    strand_curtain(shell, 'sides', hair, M, S, lambda a: S.table(LOW, a), lambda a: S.table(EDGE, a) - 0.2 * u,
                   3.2, 3.4, d0=60.0, na=18, rows=3, ridge=1.6, tooth=2.0, p=2.4)
    for sx in (-1, 1):
        # the buns sit wide and a little back, so they stand clear of the head from the front, the back and the side
        x, y = sx * 12.5 * u, -2.0 * u
        z = B.height(x, y) - 1.5 * u
        crown.cyl('tie%d' % sx, (x, y, z + 0.4 * u), 5.2 * u, 2.0 * u, tie, M=M, seg=8)
        # each bun is wound as a spiral (hairclump.coil), so it reads as twisted hair, not a ball
        coil(crown, 'bun%d' % sx, hair, M, (x, y, z + 3.4 * u), 6.4 * u, 7.8 * u, turns=1.7, stations=10,
             sides=5, thick=4.0 * u, axis_tilt=(sx * 0.8 * u, -0.4 * u))
        crown.lump('knot%d' % sx, (x + sx * 0.8 * u, y - 0.4 * u, z + 11.0 * u), 2.0 * u, dark, M=M)
