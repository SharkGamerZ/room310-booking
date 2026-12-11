"""Plain pants for a tall body: the legacy trousers of `person()`, scaled or baked for De Sensi's 1.98 m.

The same legacy code as `pants-plain` (thighs on the cushion and shins to the shoes seated, one leg from the hem
to the hip standing, rounded boxes, nothing else), kept as its own part so De Sensi's migration shares no edit
with `pants-plain`. Option `fit`: `scaled` (the reference legs, scaled by the assembler) or `desensi` (built on
his body: the legacy leg numbers are absolute offsets, not a scaled copy of the reference). Channel `main` is
the cloth (denim blue for him).
"""

from lib.fit import rebody
from lib.legacy_tess import fixed_diagonal
from lib.mesh import rbx

META = dict(
    id='pants-desensi', name='Plain pants (tall fit)', category='bottom', tags=['pants', 'trousers', 'plain'],
    author='room310', licence='CC0-1.0', legacy=True, layer=1, patterns=['plain'],
    options={'fit': ['scaled', 'desensi']},
    channels={'main': dict(label='Cloth', default='#46658a', family='cloth')},
)

DESENSI = dict(height=1.98, build='average', legs='average', head='standard')


def build(ctx, fit='scaled'):
    if fit == 'desensi':
        ctx = rebody(ctx, DESENSI)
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
