"""Pixie: a short textured crop with pointed locks at the temples, longer on one side, and sideburn wisps.

A round cap (superellipse section, 2.2 cm off the skull) with small isolated puffs, so it reads as cropped hair and
not as a helmet. The sides stop above the ears, the nape is short and ends in small points. Pointed locks hang at
the temples, longer on one side, so the cut reads as swept. The cap is `hair-crown` (a cap hides it); two pointed
sideburn wisps in front of the ears are always shown. Channel `main` is the hair.
"""

from lib.hairclump import ridges, round_dome, round_point
from lib.hairshell import Skull

META = dict(
    id='pixie', name='Pixie', category='hair', tags=['short', 'pixie', 'fringe', 'textured'],
    author='room310', licence='CC0-1.0', source='ai-assisted', layer=1,
    channels={'main': dict(label='Hair', default='#4a3226', family='hair')},
)

EDGE = [(0, 0.800), (30, 0.790), (46, 0.765), (58, 0.690), (70, 0.600),
        (90, 0.570), (115, 0.520), (150, 0.450), (180, 0.430)]
RINGS = (0.0, 0.2, 0.42, 0.64, 0.82, 0.94, 0.99)
N = 20


def build(ctx):
    S = Skull(ctx)
    u, h1, M = S.u, S.h1, ctx.M_head
    hair = ctx.channel('main')
    crown = ctx.part('head', tag='hair-crown')

    def edge(signed):
        z = S.table(EDGE, abs(signed))
        j = int(round(((signed + 180.0) % 360.0) * N / 360.0)) % N
        if 10.0 < abs(signed) < 50.0:
            # pointed locks at the temples, longer on one side so the cut reads as swept. Locks over the middle of
            # the forehead would not show: the painted face decal is drawn over hair in front of it
            # (seen in round 1212 renders)
            z -= (8.0 if signed > 0 else 4.0) if j % 2 == 0 else 2.4
        elif abs(signed) > 125.0 and j % 2 == 0:
            # small points at the nape
            z -= 2.2
        return z

    round_dome(crown, 'cap', hair, M, S, edge, h1 + 3.4 * u, gap=2.2, n=N, rings=RINGS, puff=0.9,
               bulge=ridges(N, 1.0, S.h0 + 0.62 * S.hh, h1 + 3.4 * u, phase=1))

    # pointed sideburn wisps in front of the ears, always shown (they peek out under a cap)
    shell = ctx.part('head')
    verts, faces = [], []
    for a0, a1 in ((60.0, 80.0), (-80.0, -60.0)):
        am = 0.5 * (a0 + a1)
        z_hi = S.table(EDGE, abs(am)) + 2.4
        z_lo = z_hi - 9.0
        b = len(verts)
        for signed, z, g in ((a0, z_hi, 2.0), (am, z_hi, 3.0), (a1, z_hi, 2.0), (am + (3.0 if am < 0 else -3.0),
                                                                                  z_lo, 2.4)):
            x, y = round_point(S, S.th(signed), z, g)
            verts.append((x, y, z))
        faces.append((b + 0, b + 1, b + 3))
        faces.append((b + 1, b + 2, b + 3))
    shell.mesh('wisps', verts, faces, hair, M=M)
