"""Wavy medium: shoulder-length waves with a side part.

A round cap with combed strands (the ridges sit off the centre, the parting side) and a low hairline. Below it a
curtain hangs from the temples round the back to just under the jaw at the sides and the nape at the back, and
waves: `hairwave.wavy_curtain` pushes it in and out along its height so the pixel pass draws horizontal light and
shade bands and the outline ripples. It flares 6 cm off the skull at the hem (volume), the locks end in points with
a dark under-layer between them. The cap is `hair-crown` (a cap hides it); the curtain is always shown. Channel
`main` is the hair, its dark tone the under-layer.
"""

from lib.hairclump import ridges, round_dome, strand_curtain
from lib.hairshell import Skull
from lib.hairwave import wavy_curtain

META = dict(
    id='wavy-medium', name='Wavy medium', category='hair', tags=['medium', 'wavy', 'parted'],
    author='room310', licence='CC0-1.0', source='ai-assisted', layer=1,
    channels={'main': dict(label='Hair', default='#8a5a34', family='hair')},
)

EDGE = [(0, 0.810), (30, 0.805), (46, 0.780), (58, 0.710), (70, 0.660),
        (90, 0.640), (115, 0.600), (150, 0.570), (180, 0.560)]
# hem: just under the jaw at the sides, the nape at the back
HEM = [(58, 0.480), (72, 0.180), (90, -0.020), (120, -0.110), (150, -0.140), (180, -0.150)]
RINGS = (0.0, 0.16, 0.34, 0.54, 0.72, 0.86, 0.95, 0.99)


def build(ctx):
    S = Skull(ctx)
    u, h1, M = S.u, S.h1, ctx.M_head
    hair = ctx.channel('main')
    inner = ctx.channel('main', 'd1')
    crown = ctx.part('head', tag='hair-crown')
    shell = ctx.part('head')
    z_top = h1 + 5.0 * u

    round_dome(crown, 'cap', hair, M, S, lambda a: S.table(EDGE, abs(a)) - (1.6 if 0.0 < a < 45.0 else 0.0),
               z_top, gap=3.0, rings=RINGS, bulge=ridges(20, 1.6, S.h0 + 0.6 * S.hh, z_top, phase=1))
    # the curtain starts high inside the cap (a smaller gap), so no bald band shows under a hat
    top = lambda a: S.h0 + 0.82 * S.hh
    wavy_curtain(shell, 'curtain', hair, M, S, lambda a: S.table(HEM, a), top, 2.2, 6.0, d0=58.0, na=18, rows=9,
                 ridge=1.4, tooth=2.8, amp=2.6, period=6.5, drift=1.3, grow=0.75)
    strand_curtain(shell, 'under', inner, M, S, lambda a: S.table(HEM, a) - 0.5, lambda a: S.table(HEM, a) + 9.0,
                   2.8, 4.8, d0=58.0, na=18, rows=2, ridge=0.0, tooth=0.0, p=2.4)
