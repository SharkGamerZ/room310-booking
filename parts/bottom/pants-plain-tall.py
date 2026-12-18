"""Plain straight pants baked for Francesco's tall body: thighs and shins seated, full legs standing, no hem band.

The same legacy trousers as `pants-plain` (Lorenzo's `l-pants`; Elia's and Francesco's are the same code in other
colours), but baked for one tall body: Francesco is 1.88 m, and the assembler's seated leg scale does not reproduce
the absolute thigh and shin heights of `person()`, so the geometry is built on his own frame with lib/fit.py.
The part is the tall fit only (`fit: francesco` is the single value), so a look always selects the baked variant.
Channel `main` is the cloth.
"""

from lib.fit import rebody
from lib.legacy_tess import fixed_diagonal
from lib.mesh import rbx

META = dict(
    id='pants-plain-tall', name='Plain pants (tall fit)', category='bottom',
    tags=['pants', 'trousers', 'plain'],
    author='room310', licence='CC0-1.0', legacy=True, layer=1, patterns=['plain'],
    options={'fit': ['francesco']},
    channels={'main': dict(label='Cloth', default='#29292e', family='cloth')},
)

FRANCESCO = dict(height=1.88, build='average', legs='average', head='standard')


def build(ctx, fit='francesco'):
    if fit == 'francesco':
        ctx = rebody(ctx, FRANCESCO)
    main = ctx.channel('main')
    legs = ctx.part('legs')
    M = ctx.M_root
    td, s = ctx.td, ctx.s
    for sx in (-1, 1):
        xa, xb = ctx.leg_x(sx)
        if ctx.seated:
            rbx(legs, 'thigh%d' % sx, M, (xa, -td / 2, 40), (xb, td / 2 + 23 * s, 50), main, r=1.5, seg=1)
            rbx(legs, 'shin%d' % sx, M, (xa + 0.3, td / 2 + 13 * s, 10), (xb - 0.3, td / 2 + 22 * s, 42), main,
                r=1.5, seg=1)
        else:
            rbx(legs, 'leg%d' % sx, M, (xa, -td / 2 + 1.5, 7), (xb, td / 2 - 1.5, ctx.t0 + 2), main, r=1.5, seg=1)
    fixed_diagonal(ctx)
