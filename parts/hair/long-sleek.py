"""Long sleek hair: a full cap with a centre part and a long smooth curtain down the back and past the jaw.

The cap follows the skull (1.5 cm off it, concentric bevels) with the hairline over the brows and a thin dark
centre part on top. The curtain hangs from the temples and the back of the head: it stops at the jaw at the
sides, so the face and both arms stay clear, and falls 22 cm below the chin down the back, flaring 3.4 cm out
from the skull at the hem. Unlike `long-straight` it has its own crown, so it needs no bandana. The cap is
`hair-crown` (a cap hides it); the curtain is always shown. Channel `main` is the hair, its dark tone the part.
"""

from lib.hairlong import curtain
from lib.hairshell import Skull, dome

META = dict(
    id='long-sleek', name='Long sleek', category='hair', tags=['long', 'straight', 'sleek', 'parted'],
    author='room310', licence='CC0-1.0', layer=1,
    channels={'main': dict(label='Hair', default='#5a3b26', family='hair')},
)

EDGE = [(0, 0.830), (30, 0.826), (46, 0.800), (58, 0.730), (70, 0.680),
        (90, 0.640), (115, 0.600), (150, 0.570), (180, 0.560)]
# hem: the sides stop at the jaw, the back falls well below the chin
HEM = [(62, 0.520), (74, 0.260), (90, 0.060), (105, -0.040), (125, -0.220), (150, -0.400), (180, -0.440)]
RINGS = (0.0, 0.16, 0.34, 0.54, 0.72, 0.86, 0.95, 0.99)


def build(ctx):
    S = Skull(ctx)
    u, h1, M = S.u, S.h1, ctx.M_head
    hair = ctx.channel('main')
    part_c = ctx.channel('main', 'd1')
    crown = ctx.part('head', tag='hair-crown')
    shell = ctx.part('head')
    z_top = h1 + 1.5 * u

    dome(crown, 'cap', hair, M, S, lambda a: S.table(EDGE, abs(a)), z_top, gap=1.5, taper=3.0, rings=RINGS)
    # the centre part: a thin darker strip from the front edge back over the crown
    verts, faces = [], []
    ys = (S.hd / 2 - 0.5, 6.0 * u, 0.0, -6.0 * u)
    for k, y in enumerate(ys):
        z = (S.table(EDGE, 0.0) if k == 0 else (z_top + 0.15 if abs(y) <= 6.5 * u else S.top_z(y) + 1.6))
        for dx, dz in ((-0.5, 0.0), (0.0, 0.35), (0.5, 0.0)):
            verts.append((dx, y + (1.5 if k == 0 else 0.0), z + dz))
    for k in range(len(ys) - 1):
        for col in range(2):
            faces.append((k * 3 + col, (k + 1) * 3 + col, (k + 1) * 3 + col + 1, k * 3 + col + 1))
    crown.mesh('part', verts, faces, part_c, M=M)

    top = lambda a: S.table(EDGE, a) - 0.2 * u
    curtain(shell, 'curtain', hair, M, S, lambda a: S.table(HEM, a), top, 1.5, 3.4, na=24, rows=7)
    curtain(shell, 'hem-edge', part_c, M, S, lambda a: S.table(HEM, a) - 0.3, lambda a: S.table(HEM, a) + 0.5, 3.4, 3.5,
            na=24, rows=2)
