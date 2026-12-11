"""Low sneakers: a rounded shoe block on a flat sole, one pair.

Wrapped from the legacy `person()` shoe code (Lorenzo's sneakers), seated and standing. Channel
`main` is the upper, `sole` the sole.
"""

from lib.mesh import rbx

META = dict(
    id='sneakers-low', name='Low sneakers', category='shoes', tags=['sneakers', 'casual'],
    author='room310', licence='CC0-1.0', legacy=True, layer=1,
    channels={
        'main': dict(label='Upper', default='#e3e3db', family='cloth'),
        'sole': dict(label='Sole', default='#b0b1a9', family='cloth'),
    },
)


def build(ctx):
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
