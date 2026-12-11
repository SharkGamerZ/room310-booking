"""Suit trousers: straight dress trousers, thighs and shins seated, full legs standing.

The same straight cut as `pants-plain`, with no turned-up hem and a thin darker foot hem. The
`bottom` part owns the legs. Channel `main` is the cloth, the same fabric as the suit jacket.
"""

from lib.mesh import rbx

META = dict(
    id='trousers-suit', name='Suit trousers', category='bottom', tags=['trousers', 'suit', 'formal'],
    author='room310', licence='CC0-1.0', layer=1, patterns=['plain'],
    channels={'main': dict(label='Cloth', default='#27324a', family='cloth')},
)


def build(ctx):
    main, hem = ctx.channel('main'), ctx.channel('main', 'd1')
    legs = ctx.part('legs')
    M = ctx.M_root
    td, s, t0 = ctx.td, ctx.s, ctx.t0
    for sx in (-1, 1):
        xa, xb = ctx.leg_x(sx)
        if ctx.seated:
            rbx(legs, 'thigh%d' % sx, M, (xa, -td / 2, 40), (xb, td / 2 + 23 * s, 50), main, r=1.5, seg=1)
            rbx(legs, 'shin%d' % sx, M, (xa + 0.3, td / 2 + 13 * s, 10), (xb - 0.3, td / 2 + 22 * s, 42),
                main, r=1.5, seg=1)
            legs.box('hem%d' % sx, (xa + 0.1, td / 2 + 12.8 * s, 9.6), (xb - 0.1, td / 2 + 22.2 * s, 11.2),
                     hem, M=M)
        else:
            rbx(legs, 'leg%d' % sx, M, (xa, -td / 2 + 1.5, 7), (xb, td / 2 - 1.5, t0 + 2), main, r=1.5, seg=1)
            legs.box('hem%d' % sx, (xa - 0.1, -td / 2 + 1.2, 6.8), (xb + 0.1, td / 2 - 1.2, 8.4), hem,
                     M=M, rv=0.6, seg=1)
