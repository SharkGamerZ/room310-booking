"""Long straight hair with a centre part, hanging past the shoulders and framing the face.

A flat round cap (low, combed strands, a dark centre part from the hairline back over the crown) and no fringe.
The curtain starts close to the face, so two long front sections frame it and hang in front of the shoulders,
and the back falls 30 cm under the chin line. The locks are narrow and straight with short points (a blunt,
straight cut), and a dark under-layer shows between them. Unlike `long-sleek` (side sections stop at the jaw) the
sides here fall past the chin. The cap and the part are `hair-crown` (a cap hides them); the curtain is always
shown. Channel `main` is the hair, its dark tone the part and the under-layer.
"""

import math

from lib.hairclump import ridges, round_dome, strand_curtain
from lib.hairshell import Skull

META = dict(
    id='long-straight-centre', name='Long straight, centre part', category='hair',
    tags=['long', 'straight', 'parted', 'centre-part'],
    author='room310', licence='CC0-1.0', source='ai-assisted', layer=1,
    channels={'main': dict(label='Hair', default='#3b2a20', family='hair')},
)

EDGE = [(0, 0.850), (20, 0.835), (46, 0.790), (58, 0.720), (70, 0.670),
        (90, 0.640), (115, 0.600), (150, 0.570), (180, 0.560)]
# hem: the front sections fall past the chin, the back well under it
HEM = [(52, 0.300), (64, -0.080), (80, -0.200), (100, -0.260), (130, -0.460), (155, -0.580), (180, -0.600)]
RINGS = (0.0, 0.16, 0.34, 0.54, 0.72, 0.86, 0.95, 0.99)


def build(ctx):
    S = Skull(ctx)
    u, h1, M = S.u, S.h1, ctx.M_head
    hair = ctx.channel('main')
    dark = ctx.channel('main', 'd1')
    crown = ctx.part('head', tag='hair-crown')
    shell = ctx.part('head')
    z_top = h1 + 3.6 * u
    gap = 2.6
    z_round = h1 - 6.0 * u

    round_dome(crown, 'cap', hair, M, S, lambda a: S.table(EDGE, abs(a)), z_top, gap=gap, rings=RINGS,
               z_round=z_round, bulge=ridges(20, 1.2, S.h0 + 0.6 * S.hh, z_top, phase=1))
    # the centre part: a dark strip from the front hairline back over the crown, laid on the dome
    b0 = S.section(z_round)[1] + gap

    def dome_z(y):
        return z_round + (z_top - z_round) * math.sqrt(max(0.0, 1.0 - (y / b0) ** 2))

    verts, faces = [], []
    ys = (b0 - 0.2, 0.8 * b0, 0.55 * b0, 0.25 * b0, 0.0, -0.3 * b0)
    for k, y in enumerate(ys):
        z = S.table(EDGE, 0.0) + 1.0 if k == 0 else dome_z(y) + 0.25
        w = 0.9 if k < 2 else 0.7
        for dx, dz in ((-w, 0.0), (0.0, 0.3), (w, 0.0)):
            verts.append((dx, y + (0.6 if k == 0 else 0.0), z + dz))
    for k in range(len(ys) - 1):
        for col in range(2):
            faces.append((k * 3 + col, (k + 1) * 3 + col, (k + 1) * 3 + col + 1, k * 3 + col + 1))
    crown.mesh('part', verts, faces, dark, M=M)

    # the curtain starts high inside the cap (a smaller gap), so no bald band shows under a hat
    top = lambda a: S.h0 + 0.82 * S.hh
    strand_curtain(shell, 'curtain', hair, M, S, lambda a: S.table(HEM, a), top, gap - 0.8, 5.4, d0=52.0, na=20, rows=8, ease=1.0,
                   ridge=1.8, tooth=2.2, p=2.4)
    strand_curtain(shell, 'under', dark, M, S, lambda a: S.table(HEM, a) - 0.5, lambda a: S.table(HEM, a) + 12.0,
                   2.4, 4.0, d0=70.0, na=20, rows=2, ridge=0.0, tooth=0.0, p=2.4)
