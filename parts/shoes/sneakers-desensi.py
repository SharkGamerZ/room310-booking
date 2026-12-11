"""Low sneakers for a tall body: the legacy shoes of `person()`, scaled or baked for De Sensi's 1.98 m.

The same legacy code as `sneakers-low` (a rounded upper over a flat sole box, seated feet flat under the shins,
standing feet under the legs), kept as its own part so De Sensi's migration shares no edit with `sneakers-low`.
Option `fit`: `scaled` (the reference shoes, scaled by the assembler) or `desensi` (built on his body: the shoe
length is an absolute offset times the body scale, not a scaled copy of the reference). Channels: `main` is the
upper, `sole` the sole (the same brown for him).
"""

from lib.fit import rebody
from lib.legacy_tess import fixed_diagonal
from lib.mesh import rbx

META = dict(
    id='sneakers-desensi', name='Low sneakers (tall fit)', category='shoes', tags=['sneakers', 'casual'],
    author='room310', licence='CC0-1.0', legacy=True, layer=1,
    options={'fit': ['scaled', 'desensi']},
    channels={
        'main': dict(label='Upper', default='#62442c', family='cloth'),
        'sole': dict(label='Sole', default='#62442c', family='cloth'),
    },
)

DESENSI = dict(height=1.98, build='average', legs='average', head='standard')


def build(ctx, fit='scaled'):
    if fit == 'desensi':
        ctx = rebody(ctx, DESENSI)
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
