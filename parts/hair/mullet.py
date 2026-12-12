"""Mullet: short and textured on top and at the sides, long at the back down past the nape.

The top is a round cap with puffs (cropped texture) that stops above the ears. From behind the ears a curtain of
pointed locks hangs down the back of the neck to 12 cm under the chin line and flares out, with a dark under-layer
between the points, so from the back and the side the long part reads at room size. The cap is `hair-crown` (a cap
hides it); the long back is always shown. Channel `main` is the hair, its dark tone the under-layer.
"""

from lib.hairclump import ridges, round_dome, strand_curtain, toothed
from lib.hairshell import Skull

META = dict(
    id='mullet', name='Mullet', category='hair', tags=['short', 'long', 'mullet', 'textured'],
    author='room310', licence='CC0-1.0', source='ai-assisted', layer=1,
    channels={'main': dict(label='Hair', default='#6b4a2e', family='hair')},
)

EDGE = [(0, 0.805), (30, 0.795), (46, 0.770), (58, 0.700), (70, 0.620),
        (90, 0.600), (115, 0.560), (150, 0.520), (180, 0.510)]
# the long back: from behind the ears down the nape
HEM = [(108, 0.480), (118, 0.200), (135, 0.000), (155, -0.200), (180, -0.240)]
RINGS = (0.0, 0.16, 0.34, 0.54, 0.72, 0.86, 0.95, 0.99)


def build(ctx):
    S = Skull(ctx)
    u, h1, M = S.u, S.h1, ctx.M_head
    hair = ctx.channel('main')
    inner = ctx.channel('main', 'd1')
    crown = ctx.part('head', tag='hair-crown')
    shell = ctx.part('head')
    z_top = h1 + 4.0 * u

    edge = toothed(lambda a: S.table(EDGE, abs(a)), 22, 2.6, within=40.0)
    round_dome(crown, 'cap', hair, M, S, edge, z_top, gap=2.4, n=22, rings=RINGS, puff=1.6,
               bulge=ridges(22, 1.4, S.h0 + 0.62 * S.hh, z_top))
    # the curtain starts high inside the cap (a smaller gap), so no bald band shows under a hat
    top = lambda a: S.h0 + 0.82 * S.hh
    strand_curtain(shell, 'back', hair, M, S, lambda a: S.table(HEM, a), top, 1.6, 5.4, d0=108.0, na=14, rows=6,
                   ridge=2.2, tooth=3.6, p=2.4)
    strand_curtain(shell, 'under', inner, M, S, lambda a: S.table(HEM, a) - 0.4, lambda a: S.table(HEM, a) + 10.0,
                   2.2, 4.6, d0=108.0, na=14, rows=2, ridge=0.0, tooth=0.0, p=2.4)
