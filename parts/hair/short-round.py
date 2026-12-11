"""Short rounded crop with a fringe: a round close cap with combed strands and a pointed fringe.

Round 1211b: the legacy shell (wrapped from the guest's `hair_taha`) followed the box head and read as a grey helmet.
Now a round cap (superellipse section, `hairclump.round_dome`, 2 cm off the head) is textured with small isolated bumps
(`puff`), and the fringe over the forehead is a row of short points (`hairclump.toothed`). The fringe row is the
`hair-fringe` sub-mesh a headband hides; the cap is `hair-crown` (a cap hides it) above an always-shown ring round
the ears and the nape. Channel `main` is the hair.
"""

from lib.hairclump import round_dome, round_point, strand_curtain, toothed
from lib.hairshell import Skull

META = dict(
    id='short-round', name='Short round crop', category='hair', tags=['short', 'crop', 'round'],
    author='room310', licence='CC0-1.0', layer=1,
    channels={'main': dict(label='Hair', default='#7a8896', family='hair')},
)

# hairline height (fraction of the head) by |azimuth|: a fringe low over the brow, the ear tops, a short nape
EDGE = [(0, 0.800), (30, 0.800), (46, 0.775), (58, 0.700), (72, 0.650),
        (90, 0.630), (115, 0.520), (150, 0.400), (180, 0.360)]
RINGS = (0.0, 0.16, 0.34, 0.54, 0.72, 0.86, 0.95, 0.99)


def build(ctx):
    S = Skull(ctx)
    u, h1, M = S.u, S.h1, ctx.M_head
    hair = ctx.channel('main')
    z_top = h1 + 2.6 * u
    edge = lambda a: S.table(EDGE, abs(a))
    # the cap starts a little above the hairline; under it the ring round the ears and the nape stays shown
    cap_edge = lambda a: edge(a) + (0.0 if abs(a) < 56 else 2.0 * u)
    round_dome(ctx.part('head', tag='hair-crown'), 'cap', hair, M, S, cap_edge, z_top, gap=2.0, p=3.0, rings=RINGS,
               n=24, puff=1.4)
    strand_curtain(ctx.part('head'), 'nape', hair, M, S, lambda a: edge(a), lambda a: edge(a) + 2.6 * u, 1.8, 2.2,
                   d0=56.0, na=18, rows=2, ridge=0.8, tooth=1.2, p=3.0)
    # the fringe: a strip over the brow cut into points, standing just proud of the cap
    fringe_edge = toothed(lambda a: edge(a) - 0.6, 20, 2.6, within=56.0)
    front = ctx.part('head', tag='hair-fringe')
    verts, faces = [], []
    n = 20
    cols = [j for j in range(n) if abs((360.0 * j / n + 180.0) % 360.0 - 180.0) <= 56.0]
    cols.sort(key=lambda j: (360.0 * j / n + 180.0) % 360.0 - 180.0)
    for j in cols:
        signed = (360.0 * j / n + 180.0) % 360.0 - 180.0
        th = S.th(signed)
        zb = fringe_edge(signed)
        zt = edge(signed) + 4.0 * u
        for z, g in ((zb, 2.3), (zt, 2.1)):
            x, y = round_point(S, th, z, g, 3.0)
            verts.append((x, y, z))
    for k in range(len(cols) - 1):
        a, b = 2 * k, 2 * (k + 1)
        faces.append((a, b, b + 1, a + 1))
    front.mesh('fringe', verts, faces, hair, M=M)
