"""Short messy hair: a rounded cap with a ragged front edge, a few knobs on top, tidy round the ears and nape.

The cap follows the skull (1.3 cm off it, bevels concentric with the head's own, 9.5 head units vertical and
8.5 on top). Seven pointed locks lie on the forehead just proud of the cap, so the front edge is ragged but part of
the surface: no loose boxes stand out from the face. Four low knobs on top break the outline. The cap and the
knobs are `hair-crown` (a cap hides them), the locks `hair-fringe` (a beanie hides them too), the band round the
ears and the nape is always shown. Channel `main` is the hair colour.
"""

from lib.hair import hair_bumps
from lib.hairshell import Skull, band, dome

META = dict(
    id='short-messy', name='Short messy', category='hair', tags=['short', 'messy'],
    author='room310', licence='CC0-1.0', layer=1,
    channels={'main': dict(label='Hair', default='#3a2a23', family='hair')},
)

EDGE = [(0, 0.835), (32, 0.830), (46, 0.808), (54, 0.745), (64, 0.690),
        (90, 0.655), (105, 0.610), (120, 0.500), (150, 0.372), (180, 0.335)]
LOW = [(60, 0.760), (75, 0.630), (90, 0.570), (120, 0.400), (150, 0.290), (180, 0.250)]
RINGS = (0.0, 0.26, 0.52, 0.76, 0.92, 0.99)
N = 24
TEETH = (-40.0, -26.0, -13.0, 0.0, 13.0, 26.0, 40.0)
DROP = (0.060, 0.095, 0.050, 0.085, 0.055, 0.100, 0.060)   # how far each tooth hangs below the hairline (head heights)


def build(ctx):
    S = Skull(ctx)
    u, h1, M = S.u, S.h1, ctx.M_head
    c = ctx.channel('main')
    crown = ctx.part('head', tag='hair-crown')
    fringe = ctx.part('head', tag='hair-fringe')
    shell = ctx.part('head')

    dome(crown, 'cap', c, M, S, lambda a: S.table(EDGE, abs(a)), h1 + 1.6 * u, gap=1.3, taper=2.6, n=N, rings=RINGS)
    hair_bumps(crown, 'bump', M, c, ctx.geo, [(-8, -2, 2.4), (6, 4, 2.6), (0, -9, 2.2), (-3, 9, 1.9)], r=4.2, h=2.2)
    band(shell, 'nape', c, M, S, lambda a: S.table(LOW, abs(a)), lambda a: S.table(EDGE, abs(a)) - 0.2 * u, gap=1.1)

    # the ragged fringe: seven pointed locks lying on the forehead (a hair's breadth proud of the cap), so the
    # front edge is jagged but part of the surface: no loose boxes stand out from the face
    verts, faces = [], []
    for a, d in zip(TEETH, DROP):
        z_hi = S.table(EDGE, abs(a)) + 0.05 * S.hh
        z_lo = S.table(EDGE, abs(a)) - d * S.hh
        for da, z in ((-6.0, z_hi), (6.0, z_hi), (0.0, z_lo)):
            x, y = S.surf(S.th(a + da), z, 1.5)
            verts.append((x, y, z))
        k = len(verts) - 3
        faces.append((k, k + 2, k + 1))
    fringe.mesh('locks', verts, faces, c, M=M)
