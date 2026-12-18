"""Work boots: a rounded shoe block on a flat sole, one pair, built on Francesco's own body.

Wrapped from the legacy `person()` shoe code (Francesco's `boot` upper and `boot-y` sole), seated and standing.
The geometry is the same block as `sneakers-low`; the difference is only the colour, so the part exists
under Francesco's id rather than sharing the low sneakers. Francesco is 1.88 m, and the assembler's seated leg scale
does not reproduce the absolute shoe heights of `person()`, so the part also ships a baked `fit` variant
built on his body (lib/fit.py). Channel `main` is the upper, `sole` the sole.
"""

from lib.fit import rebody
from lib.legacy_tess import fixed_diagonal
from lib.mesh import rbx

META = dict(
    id='boots-work', name='Work boots', category='shoes', tags=['boots', 'work', 'leather'],
    author='room310', licence='CC0-1.0', legacy=True, layer=1,
    options={'fit': ['scaled', 'francesco']},
    channels={
        'main': dict(label='Upper', default='#211f1f', family='cloth'),
        'sole': dict(label='Sole', default='#e2c24e', family='cloth'),
    },
)

FRANCESCO = dict(height=1.88, build='average', legs='average', head='standard')


def build(ctx, fit='scaled'):
    if fit == 'francesco':
        ctx = rebody(ctx, FRANCESCO)
    shoe, sole = ctx.channel('main'), ctx.channel('sole')
    legs = ctx.part('legs')
    M = ctx.M_root
    td, s = ctx.td, ctx.s
    for sx in (-1, 1):
        xa, xb = ctx.leg_x(sx)
        if ctx.seated:
            rbx(legs, 'shoe%d' % sx, M, (xa - 0.5, td / 2 + 11 * s, 2), (xb + 0.5, td / 2 + 29 * s, 10),
                shoe, r=2.5, rt=2.5, seg=1)
            legs.box('sole%d' % sx, (xa - 0.5, td / 2 + 11 * s, 0.5), (xb + 0.5, td / 2 + 29 * s, 2.5),
                     sole, M=M)
        else:
            rbx(legs, 'shoe%d' % sx, M, (xa - 0.6, -td / 2 + 0.5, 1.2), (xb + 0.6, td / 2 + 7 * s, 8),
                shoe, r=2.5, rt=2.5, seg=1)
            legs.box('sole%d' % sx, (xa - 0.6, -td / 2 + 0.5, 0), (xb + 0.6, td / 2 + 7 * s, 1.4),
                     sole, M=M)
    fixed_diagonal(ctx)
