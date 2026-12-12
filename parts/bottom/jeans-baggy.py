"""Baggy jeans: wide legs with a deep, dark hem that pools over the shoes.

The `bottom` part owns the legs. Both legs are 3 to 4 cm wider than the straight jeans on the outer
side, and the hem reaches down over the heel of the shoe, so only the toe shows. The wide stance is
the cue at room size. Channel `main` is the denim, `accent` the darker hem.
"""

from lib.lowerkit import leg_box

META = dict(
    id='jeans-baggy', name='Baggy jeans', category='bottom', tags=['jeans', 'trousers', 'casual', 'baggy'],
    author='room310', licence='CC0-1.0', layer=1, patterns=['plain'],
    channels={'main': dict(label='Denim', default='#4a6a94', family='cloth'),
              'accent': dict(label='Hem', default='#2f4766', family='cloth')},
)


def build(ctx):
    main, accent = ctx.channel('main'), ctx.channel('accent')
    legs = ctx.part('legs')
    M = ctx.M_root
    td, s, t0 = ctx.td, ctx.s, ctx.t0
    for sx in (-1, 1):
        base = ctx.leg_x(sx)
        if ctx.seated:
            leg_box(legs, 'thigh%d' % sx, M, sx, base, -td / 2 - 1.0, td / 2 + 23.6 * s, 39.2, 51.2, main, inner=0.4, outer=2.4)
            leg_box(legs, 'shin%d' % sx, M, sx, base, td / 2 + 12.4 * s, td / 2 + 24.0 * s, 4.5, 41.5, main, inner=0.4, outer=2.9)
            leg_box(legs, 'hem%d' % sx, M, sx, base, td / 2 + 12.0 * s, td / 2 + 24.4 * s, 4.0, 8.2, accent, inner=0.5, outer=3.2, r=1.2)
        else:
            leg_box(legs, 'thigh%d' % sx, M, sx, base, -td / 2 - 0.2, td / 2 + 0.2, 22, t0 + 2.2, main, inner=0.4, outer=2.4)
            leg_box(legs, 'shin%d' % sx, M, sx, base, -td / 2 - 1.2, td / 2 + 1.2, 4, 23, main, inner=0.4, outer=3.0)
            leg_box(legs, 'hem%d' % sx, M, sx, base, -td / 2 - 1.5, td / 2 + 1.5, 3.2, 7.2, accent, inner=0.5, outer=3.3, r=1.2)
