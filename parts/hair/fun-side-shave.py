"""Side shave: the left side of the head shaved close, the right side grown long, and a thick swoop of hair that
sweeps from the shaved side over the forehead and down past the right cheek.

The shaved side is a thin scalp-coloured veil (the skin mixed toward the hair colour, `shade` tone `v2`), the long
side a full cap with a strand curtain to the jaw, the swoop a flat swept loaf. The cap and the swoop are `hair-crown`
(a cap hides them), the long curtain and the veil stay. Channel `main` is the hair, `shade` the shaved side.
"""

from lib.funkit import half_dome, strand_range
from lib.hairclump import ridges
from lib.hairshell import Skull, sweep

META = dict(
    id='fun-side-shave', name='Side shave', category='hair', tags=['long-top', 'shaved', 'asymmetric', 'fun'],
    author='room310', licence='CC0-1.0', layer=1,
    channels={'main': dict(label='Hair', default='#3a2a23', family='hair'),
              'shade': dict(label='Shaved side', default='#e8b592', family='skin')},
)

STUBBLE = [(0, 0.830), (32, 0.826), (46, 0.806), (54, 0.740), (64, 0.690),
           (90, 0.640), (105, 0.600), (120, 0.500), (150, 0.400), (180, 0.360)]
EDGE = [(0, 0.830), (32, 0.826), (46, 0.800), (58, 0.730), (70, 0.670),
        (90, 0.630), (115, 0.590), (150, 0.550), (180, 0.540)]
HEM = [(62, 0.520), (74, 0.250), (90, 0.060), (120, 0.040), (150, 0.040), (180, 0.040)]


def build(ctx):
    S = Skull(ctx)
    u, h0, hh, h1, M = S.u, S.h0, S.hh, S.h1, ctx.M_head
    hair = ctx.channel('main')
    veil = 'ch:shade:v2'
    crown = ctx.part('head', tag='hair-crown')
    shell = ctx.part('head')
    z_top = h1 + 3.4 * u
    # the long right side (-180..0): a full cap and a curtain to the jaw
    half_dome(crown, 'cap-r', hair, M, S, lambda a: S.table(EDGE, abs(a)), z_top, 3.0, -180.0, 0.0, m=10,
              bulge=ridges(20, 1.6, h0 + 0.6 * hh, z_top))
    strand_range(shell, 'curtain-r', hair, M, S, lambda a: S.table(HEM, a), lambda a: S.table(EDGE, a) - 0.2 * u,
                 3.0, 5.0, 180.0, 298.0, na=10, rows=5, ridge=2.0, tooth=3.0)
    # the shaved left side (0..180): a thin veil on the skull
    half_dome(crown, 'veil-l', veil, M, S, lambda a: S.table(STUBBLE, abs(a)), h1 + 0.45 * u, 0.45, 0.0, 180.0, m=10,
              mode='rrect', taper=2.0, rings=(0.0, 0.34, 0.68, 0.92, 0.985))
    # the swoop: from the shaved side over the forehead, down past the right cheek
    path = [(-12.0, 11.0, h1 + 0.5, 4.8, 1.6), (-4.0, 14.5, h1 + 5.0, 6.0, 2.6), (7.0, 15.0, h1 + 5.5, 6.4, 2.8),
            (16.0, 13.5, h1 + 1.5, 5.8, 2.6), (22.5, 11.0, h1 - 9.0, 5.0, 2.4), (24.5, 8.0, h1 - 23.0, 4.0, 2.0)]
    st = [(x, y, z, w, t, (0.0, 1.0, 0.0)) for x, y, z, w, t in path]
    sweep(crown, 'swoop', hair, M, st, sides=6)
