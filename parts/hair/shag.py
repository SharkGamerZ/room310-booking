"""Shag: choppy layered hair with curtain bangs, a short layer round the cheeks and a longer one to the neck.

A round cap with big puffs (volume and chop on the crown) and a fringe cut into points, parted in the middle like
curtain bangs. Two layers of pointed locks hang below it: a short one that flares out at the cheekbones and a longer
one under it down to the neck, so the outline steps out twice and the hems read as a choppy, layered cut. The cap is
`hair-crown` (a cap hides it); both layers are always shown. Channel `main` is the hair, its dark tone the lower
layer's under-side.
"""

from lib.hairclump import ridges, round_dome, strand_curtain
from lib.hairshell import Skull

META = dict(
    id='shag', name='Shag', category='hair', tags=['medium', 'shag', 'layered', 'fringe'],
    author='room310', licence='CC0-1.0', source='ai-assisted', layer=1,
    channels={'main': dict(label='Hair', default='#7a5232', family='hair')},
)

EDGE = [(0, 0.800), (30, 0.790), (46, 0.770), (58, 0.700), (70, 0.650),
        (90, 0.630), (115, 0.600), (150, 0.570), (180, 0.560)]
# the short layer ends at the cheekbones, the long one at the neck
HEM_UP = [(50, 0.640), (70, 0.480), (90, 0.430), (130, 0.400), (180, 0.400)]
HEM_LO = [(62, 0.380), (76, 0.120), (95, -0.020), (130, -0.080), (180, -0.100)]
RINGS = (0.0, 0.16, 0.34, 0.54, 0.72, 0.86, 0.95, 0.99)
N = 20


def build(ctx):
    S = Skull(ctx)
    u, h1, M = S.u, S.h1, ctx.M_head
    hair = ctx.channel('main')
    inner = ctx.channel('main', 'd1')
    crown = ctx.part('head', tag='hair-crown')
    shell = ctx.part('head')
    z_top = h1 + 5.0 * u

    def edge(signed):
        # curtain bangs: parted in the middle, the points get longer away from the part
        z = S.table(EDGE, abs(signed))
        a = abs(signed)
        if 8.0 < a < 50.0:
            j = int(round(((signed + 180.0) % 360.0) * N / 360.0)) % N
            z -= (2.0 + 3.6 * min(1.0, a / 40.0)) if j % 2 == 0 else 1.2
        return z

    round_dome(crown, 'cap', hair, M, S, edge, z_top, gap=3.0, n=N, rings=RINGS, puff=1.4,
               bulge=ridges(N, 1.6, S.h0 + 0.6 * S.hh, z_top, phase=1))
    # the curtain starts high inside the cap (a smaller gap), so no bald band shows under a hat
    top = lambda a: S.h0 + 0.82 * S.hh
    # the short top layer flares out wide over the long one
    strand_curtain(shell, 'upper', hair, M, S, lambda a: S.table(HEM_UP, a), top, 2.2, 6.4, d0=50.0, na=20, rows=4,
                   ridge=2.0, tooth=3.0, p=2.4)
    strand_curtain(shell, 'lower', hair, M, S, lambda a: S.table(HEM_LO, a), lambda a: S.table(HEM_UP, a) + 6.0,
                   3.4, 5.6, d0=62.0, na=20, rows=4, ridge=2.2, tooth=3.4, p=2.4)
    strand_curtain(shell, 'under', inner, M, S, lambda a: S.table(HEM_LO, a) - 0.4,
                   lambda a: S.table(HEM_LO, a) + 8.0, 2.8, 4.6, d0=62.0, na=20, rows=2, ridge=0.0, tooth=0.0, p=2.4)
