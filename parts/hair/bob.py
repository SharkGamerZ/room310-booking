"""Bob: chin-length hair in a smooth bell round the head, with a straight fringe.

A cap follows the skull (1.5 cm off it, concentric bevels) with the hairline low across the forehead (a straight
fringe above the brows). Below it a curtain hangs from the temples and the back down to the jaw, flaring out 3.2 cm
from the skull at the hem so the silhouette is a bell wider than the head, both ears covered, the face framed. The
cap is `hair-crown`, the curtain is always shown (a cap sits on top of it). Channel `main` is the hair, its dark
tone the inside of the hem.
"""

from lib.hairclump import ridges, round_dome, strand_curtain, toothed
from lib.hairshell import Skull

META = dict(
    id='bob', name='Bob', category='hair', tags=['medium', 'bob', 'fringe'],
    author='room310', licence='CC0-1.0', layer=1,
    channels={'main': dict(label='Hair', default='#6b4e33', family='hair')},
)

EDGE = [(0, 0.795), (30, 0.795), (46, 0.775), (58, 0.700), (70, 0.650),
        (90, 0.630), (115, 0.600), (150, 0.570), (180, 0.560)]
# the hem of the curtain: down to the jaw at the sides and the back
HEM = [(62, 0.520), (74, 0.250), (90, 0.060), (120, 0.040), (150, 0.040), (180, 0.040)]
RINGS = (0.0, 0.16, 0.34, 0.54, 0.72, 0.86, 0.95, 0.99)


def build(ctx):
    S = Skull(ctx)
    u, h1, M = S.u, S.h1, ctx.M_head
    hair = ctx.channel('main')
    inner = ctx.channel('main', 'd1')
    crown = ctx.part('head', tag='hair-crown')
    shell = ctx.part('head')

    z_top = h1 + 5.0 * u
    # a round crown (superellipse section, not the head's box) with combed strands meeting at the top and a
    # pointed fringe
    edge = toothed(lambda a: S.table(EDGE, abs(a)), 20, 5.0)
    round_dome(crown, 'cap', hair, M, S, edge, z_top, gap=3.0, rings=RINGS,
               bulge=ridges(20, 1.8, S.h0 + 0.6 * S.hh, z_top))
    # the curtain hangs as locks with pointed ends; the dark underlayer shows between the points
    top = lambda a: S.table(EDGE, a) - 0.2 * u
    strand_curtain(shell, 'curtain', hair, M, S, lambda a: S.table(HEM, a), top, 3.0, 5.0, na=22, rows=5,
                   ridge=2.2, tooth=3.0, p=2.4)
    strand_curtain(shell, 'under', inner, M, S, lambda a: S.table(HEM, a) - 0.4, lambda a: S.table(HEM, a) + 9.0,
                   2.6, 4.2, na=22, rows=2, ridge=0.0, tooth=0.0, p=2.4)
