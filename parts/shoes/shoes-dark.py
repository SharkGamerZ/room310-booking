"""Dark rounded shoes on a flat sole, one pair.

Wrapped from the legacy `person()` shoe code (Pontarelli's `p-shoe` on the `boot` sole: the same
boxes as `sneakers-low`), with a baked fit: option `fit` is `scaled` (reference shoes, scaled by the
assembler) or `pontarelli` (shoes built on his 1.80 m slim body, so the foot keeps its real length
and height). Channel `main` is the upper, `sole` the sole.
"""

from lib.fit import rebody
from lib.mesh import rbx

META = dict(
    id='shoes-dark', name='Dark shoes', category='shoes', tags=['shoes', 'dark', 'plain'],
    author='room310', licence='CC0-1.0', legacy=True, layer=1,
    options={'fit': ['scaled', 'pontarelli']},
    channels={
        'main': dict(label='Upper', default='#2e2b29', family='cloth'),
        'sole': dict(label='Sole', default='#211f1f', family='cloth'),
    },
)

PONTARELLI = dict(height=1.8, build='slim', legs='average', head='standard')


def build(ctx, fit='scaled'):
    if fit == 'pontarelli':
        ctx = rebody(ctx, PONTARELLI)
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
