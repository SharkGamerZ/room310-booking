"""Split-dye bob: the head is cut in two down the middle, one half in one colour, the other half in another.

A round cap with combed strands and a fringe of points, and a strand curtain down to the jaw, both built in two halves
that meet on the centre line (`funkit.half_dome`, `funkit.strand_range`) so there is no crack between the colours.
From the front the face is framed by two bright halves; from the back a clean vertical split. The cap is `hair-crown`
(a cap hides it), the curtain stays. Channel `main` is the person's left half, `second` the right half.
"""

from lib.funkit import half_dome, strand_range
from lib.hairclump import ridges, toothed
from lib.hairshell import Skull

META = dict(
    id='fun-rainbow-split', name='Split-dye bob', category='hair', tags=['medium', 'bob', 'two-tone', 'fun'],
    author='room310', licence='CC0-1.0', layer=1,
    channels={'main': dict(label='Left half', default='#e8508f', family='hair'),
              'second': dict(label='Right half', default='#35b6e8', family='hair')},
)

EDGE = [(0, 0.795), (30, 0.795), (46, 0.775), (58, 0.700), (70, 0.650),
        (90, 0.630), (115, 0.600), (150, 0.570), (180, 0.560)]
HEM = [(62, 0.520), (74, 0.250), (90, 0.060), (120, 0.040), (150, 0.040), (180, 0.040)]


def build(ctx):
    S = Skull(ctx)
    u, h0, hh, h1, M = S.u, S.h0, S.hh, S.h1, ctx.M_head
    crown = ctx.part('head', tag='hair-crown')
    shell = ctx.part('head')
    z_top = h1 + 5.0 * u
    edge = toothed(lambda a: S.table(EDGE, abs(a)), 20, 5.0)
    bulge = ridges(20, 1.8, h0 + 0.6 * hh, z_top)
    top = lambda a: S.table(EDGE, a) - 0.2 * u
    hem = lambda a: S.table(HEM, a)
    for name, s0, s1, ch in (('l', 0.0, 180.0, 'main'), ('r', -180.0, 0.0, 'second')):
        g = ctx.channel(ch)
        half_dome(crown, 'cap-' + name, g, M, S, edge, z_top, 3.0, s0, s1, m=10, rings=(0.0, 0.16, 0.34, 0.54, 0.72, 0.86, 0.95, 0.99),
                  bulge=bulge)
        c0, c1 = (62.0, 180.0) if name == 'l' else (180.0, 298.0)
        strand_range(shell, 'curtain-' + name, g, M, S, hem, top, 3.0, 5.0, c0, c1, na=12, rows=5, ridge=2.2, tooth=3.0)
