"""Low black shoes fitted to Taha's broad 1.78 m body: a rounded shoe block on a flat sole, one pair.

The same legacy shoe geometry as `sneakers-low`, baked on his own body through the `fit` option, so
the seated shoe length and its forward offset stay the legacy ones. Channel `main` is the upper,
`sole` the sole (both the legacy `boot` group on his look).
"""

from lib.fit import rebody
from lib.legacy_tess import fixed_diagonal
from lib.mesh import rbx

META = dict(
    id='sneakers-taha', name='Low shoes (Taha fit)', category='shoes', tags=['shoes', 'low', 'boot'],
    author='room310', licence='CC0-1.0', legacy=True, layer=1,
    options={'fit': ['scaled', 'taha']},
    channels={
        'main': dict(label='Upper', default='#211f1f', family='cloth'),
        'sole': dict(label='Sole', default='#211f1f', family='cloth'),
    },
)

TAHA = dict(height=1.78, build='broad', legs='average', head='standard')


def build(ctx, fit='scaled'):
    body = rebody(ctx, TAHA) if fit == 'taha' else ctx
    shoe, sole = ctx.channel('main'), ctx.channel('sole')
    legs = ctx.part('legs')
    M = body.M_root
    td, s = body.td, body.s
    for sx in (-1, 1):
        xa, xb = body.leg_x(sx)
        if body.seated:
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
