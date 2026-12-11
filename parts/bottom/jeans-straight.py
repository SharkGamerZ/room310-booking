"""Straight jeans: thighs and shins seated, full legs standing, with a turned-up hem.

The `bottom` part owns the legs: nothing else draws them, so a character without a bottom has
no legs. Geometry is the legacy trousers of `person()` (thighs on the cushion, shins to the shoes,
standing legs from the hem to the hip) with a lighter hem band. Channel `main` is the denim,
`accent` the hem.
"""

from lib.mesh import rbx

META = dict(
    id='jeans-straight', name='Straight jeans', category='bottom', tags=['jeans', 'trousers', 'casual'],
    author='room310', licence='CC0-1.0', layer=1, patterns=['plain'],
    channels={'main': dict(label='Denim', default='#3a5578', family='cloth'),
              'accent': dict(label='Hem', default='#6f8fb5', family='cloth')},
)


def build(ctx):
    main, accent = ctx.channel('main'), ctx.channel('accent')
    legs = ctx.part('legs')
    M = ctx.M_root
    td, s, t0 = ctx.td, ctx.s, ctx.t0
    for sx in (-1, 1):
        xa, xb = ctx.leg_x(sx)
        if ctx.seated:
            rbx(legs, 'thigh%d' % sx, M, (xa, -td / 2, 40), (xb, td / 2 + 23 * s, 50), main, r=1.5, seg=1)
            rbx(legs, 'shin%d' % sx, M, (xa + 0.3, td / 2 + 13 * s, 10), (xb - 0.3, td / 2 + 22 * s, 42), main,
                r=1.5, seg=1)
            legs.box('hem%d' % sx, (xa + 0.0, td / 2 + 12.7 * s, 9.6), (xb - 0.0, td / 2 + 22.3 * s, 12.6), accent,
                     M=M, rv=0.8, seg=1)
        else:
            rbx(legs, 'leg%d' % sx, M, (xa, -td / 2 + 1.5, 7), (xb, td / 2 - 1.5, t0 + 2), main, r=1.5, seg=1)
            legs.box('hem%d' % sx, (xa - 0.3, -td / 2 + 1.2, 6.6), (xb + 0.3, td / 2 - 1.2, 9.6), accent, M=M,
                     rv=0.8, seg=1)
