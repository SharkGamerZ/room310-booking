"""Dreadlocks: a round cap with rope ridges and fifteen thick locks hanging round the sides and the back.

A round cap (`hairc.bowl`, 2.4 cm off the skull) with every other meridian raised, so the top reads as ropes
running to the crown. Fifteen locks (`hairc.rope`, square section that twists) hang from under the cap rim
round the sides and the back, flaring out from the head: the side locks stop at the cheek, so the face stays
open, the back ones fall to the nape below the jaw. They alternate the hair colour and its darker tone, and a dark
under-curtain fills the gaps between them, so at room size the hair is a fringe of vertical stripes with a
ragged hem. The cap is `hair-crown` (a cap hides it); the locks and the under-curtain are always shown. Channel
`main` is the hair.
"""

from lib.hairc import Bowl, bowl, rope
from lib.hairclump import ridges, strand_curtain
from lib.hairshell import Skull

META = dict(
    id='dreadlocks', name='Dreadlocks', category='hair', tags=['long', 'locs', 'dreadlocks'],
    author='room310', licence='CC0-1.0', layer=1,
    channels={'main': dict(label='Hair', default='#2f231d', family='hair')},
)

EDGE = [(0, 0.830), (30, 0.826), (46, 0.800), (58, 0.730), (70, 0.690),
        (90, 0.660), (115, 0.620), (150, 0.580), (180, 0.570)]
# where each lock ends: by the cheek at the sides, below the jaw at the back
HEM = [(56, 0.400), (75, 0.260), (95, 0.150), (130, 0.030), (180, -0.020)]
LOCKS = (58, 74, 90, 106, 122, 138, 154, 170)


def build(ctx):
    S = Skull(ctx)
    u, h0, hh, h1, M = S.u, S.h0, S.hh, S.h1, ctx.M_head
    hair = ctx.channel('main')
    dark = ctx.channel('main', 'd1')
    crown = ctx.part('head', tag='hair-crown')
    shell = ctx.part('head')

    B = Bowl(S, h1 + 2.6 * u, gap=2.4, p=2.3, z_round=h0 + 0.52 * hh, vpow=1.9, clear=1.4)
    bowl(crown, 'cap', hair, M, B, lambda a: S.table(EDGE, abs(a)), n=16,
         rings=(0.0, 0.25, 0.5, 0.75, 0.94), bulge=ridges(16, 2.6, h0 + 0.5 * hh, B.z_top))
    strand_curtain(shell, 'under', dark, M, S, lambda a: S.table(HEM, a) - 0.5,
                   lambda a: S.table(EDGE, a) - 0.2 * u, 2.2, 3.6, d0=56.0, na=10, rows=2, ridge=0.0, tooth=0.0,
                   p=2.3)
    signs = [s * a for a in LOCKS for s in (-1, 1)] + [180]
    for i, signed in enumerate(sorted(signs)):
        a = abs(signed)
        z0 = S.table(EDGE, a) + 2.0
        z1 = S.table(HEM, a) - (1.5 if i % 2 else 0.0)
        pts = []
        for k, t in enumerate((0.0, 0.35, 0.7, 1.0)):
            z = z0 + (z1 - z0) * t
            pts.append(B.point(signed + (2.0 if i % 2 else -2.0) * t, z, 1.0 + 3.2 * t))
        radii = [2.4, 2.7, 2.4, 1.5]
        rope(shell, 'lock%d' % i, hair if i % 2 == 0 else dark, M, pts, radii, sides=4, twist=0.6)
