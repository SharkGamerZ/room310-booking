"""Plain dark slim trousers: thighs and shins seated, full legs standing, no hem band.

Wrapped from the legacy trousers of `person()` (Pontarelli's `p-pants`: the same boxes as
`pants-plain`), with a baked fit: option `fit` is `scaled` (reference legs, scaled by the assembler)
or `pontarelli` (legs built on his 1.80 m slim body, so the leg length and foot room stay exact).
Channel `main` is the cloth.
"""

from lib.fit import rebody
from lib.legacy_tess import fixed_diagonal
from lib.mesh import rbx

META = dict(
    id='pants-slim', name='Slim plain trousers', category='bottom', tags=['pants', 'trousers', 'plain'],
    author='room310', licence='CC0-1.0', legacy=True, layer=1, patterns=['plain'],
    options={'fit': ['scaled', 'pontarelli']},
    channels={'main': dict(label='Cloth', default='#44474d', family='cloth')},
)

PONTARELLI = dict(height=1.8, build='slim', legs='average', head='standard')


def build(ctx, fit='scaled'):
    if fit == 'pontarelli':
        ctx = rebody(ctx, PONTARELLI)
    main = ctx.channel('main')
    legs = ctx.part('legs')
    M = ctx.M_root
    td, s, t0 = ctx.td, ctx.s, ctx.t0
    for sx in (-1, 1):
        xa, xb = ctx.leg_x(sx)
        if ctx.seated:
            rbx(legs, 'thigh%d' % sx, M, (xa, -td / 2, 40), (xb, td / 2 + 23 * s, 50), main, r=1.5, seg=1)
            rbx(legs, 'shin%d' % sx, M, (xa + 0.3, td / 2 + 13 * s, 10), (xb - 0.3, td / 2 + 22 * s, 42), main,
                r=1.5, seg=1)
        else:
            rbx(legs, 'leg%d' % sx, M, (xa, -td / 2 + 1.5, 7), (xb, td / 2 - 1.5, t0 + 2), main, r=1.5, seg=1)
    fixed_diagonal(ctx)
