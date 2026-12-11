"""Bob: chin-length hair in a smooth bell round the head, with a straight fringe.

A cap follows the skull (1.5 cm off it, concentric bevels) with the hairline low across the forehead (a straight
fringe above the brows). Below it a curtain hangs from the temples and the back down to the jaw, flaring out 3.2 cm
from the skull at the hem so the silhouette is a bell wider than the head, both ears covered, the face framed. The
cap is `hair-crown`, the curtain is always shown (a cap sits on top of it). Channel `main` is the hair, its dark
tone the inside of the hem.
"""

from lib.hairlong import curtain
from lib.hairshell import Skull, dome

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

    dome(crown, 'cap', hair, M, S, lambda a: S.table(EDGE, abs(a)), h1 + 1.6 * u, gap=1.5, taper=3.0, rings=RINGS)
    # the curtain: one skin from the hem up under the cap, flaring outward towards the hem
    top = lambda a: S.table(EDGE, a) - 0.2 * u
    curtain(shell, 'curtain', hair, M, S, lambda a: S.table(HEM, a), top, 1.5, 3.4)
    # a darker strip along the hem reads as the thickness of the cut
    curtain(shell, 'hem-edge', inner, M, S, lambda a: S.table(HEM, a) - 0.3, lambda a: S.table(HEM, a) + 0.5, 3.4, 3.5,
            rows=2)
