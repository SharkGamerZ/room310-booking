"""Dress shoes: a low black shoe block on a thin sole, one pair.

The same foot boxes as the sneakers, lower and slightly longer, with a thin sole instead of a
platform. Seated and standing. Channel `main` is the leather, the sole one dark step of it.
"""

from lib.mesh import rbx

META = dict(
    id='shoes-dress', name='Dress shoes', category='shoes', tags=['shoes', 'dress', 'formal'],
    author='room310', licence='CC0-1.0', layer=1,
    channels={'main': dict(label='Leather', default='#14110f', family='cloth')},
)


def build(ctx):
    shoe, sole = ctx.channel('main'), ctx.channel('main', 'd1')
    legs = ctx.part('legs')
    M = ctx.M_root
    td, s = ctx.td, ctx.s
    for sx in (-1, 1):
        xa, xb = ctx.leg_x(sx)
        if ctx.seated:
            rbx(legs, 'shoe%d' % sx, M, (xa - 0.5, td / 2 + 10 * s, 1.2), (xb + 0.5, td / 2 + 29 * s, 8.0),
                shoe, r=2.2, rt=2.2, seg=1)
            legs.box('sole%d' % sx, (xa - 0.5, td / 2 + 10 * s, 0.2), (xb + 0.5, td / 2 + 29 * s, 1.5),
                     sole, M=M)
        else:
            rbx(legs, 'shoe%d' % sx, M, (xa - 0.5, -td / 2 + 0.5, 1.2), (xb + 0.5, td / 2 + 7 * s, 7.6),
                shoe, r=2.2, rt=2.2, seg=1)
            legs.box('sole%d' % sx, (xa - 0.5, -td / 2 + 0.5, 0), (xb + 0.5, td / 2 + 7 * s, 1.4), sole, M=M)
