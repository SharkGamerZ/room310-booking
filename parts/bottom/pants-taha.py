"""Plain straight pants fitted to Taha's broad 1.78 m body: thighs and shins seated, full legs standing.

The same legacy trousers as `pants-plain`, but authored on his own body through the `fit` option, so
the fixed forward offsets of the thighs, the shins and the shoes stay the legacy ones instead of
being stretched by the assembler's seated leg depth scale. The `bottom` part owns the legs: nothing
else draws them. Channel `main` is the cloth.
"""

from lib.fit import rebody
from lib.legacy_tess import fixed_diagonal
from lib.mesh import rbx

META = dict(
    id='pants-taha', name='Plain pants (Taha fit)', category='bottom', tags=['pants', 'trousers', 'plain'],
    author='room310', licence='CC0-1.0', legacy=True, layer=1, patterns=['plain'],
    options={'fit': ['scaled', 'taha']},
    channels={'main': dict(label='Cloth', default='#b1afa9', family='cloth')},
)

TAHA = dict(height=1.78, build='broad', legs='average', head='standard')


def build(ctx, fit='scaled'):
    body = rebody(ctx, TAHA) if fit == 'taha' else ctx
    main = ctx.channel('main')
    legs = ctx.part('legs')
    M = body.M_root
    td, s = body.td, body.s
    for sx in (-1, 1):
        xa, xb = body.leg_x(sx)
        if body.seated:
            rbx(legs, 'thigh%d' % sx, M, (xa, -td / 2, 40), (xb, td / 2 + 23 * s, 50), main, r=1.5, seg=1)
            rbx(legs, 'shin%d' % sx, M, (xa + 0.3, td / 2 + 13 * s, 10), (xb - 0.3, td / 2 + 22 * s, 42),
                main, r=1.5, seg=1)
        else:
            rbx(legs, 'leg%d' % sx, M, (xa, -td / 2 + 1.5, 7), (xb, td / 2 - 1.5, body.t0 + 2), main,
                r=1.5, seg=1)
    fixed_diagonal(ctx)
