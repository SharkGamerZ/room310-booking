"""Slim jeans: narrow legs that taper to the ankle, a gap between the knees and a pale turned-up hem.

The `bottom` part owns the legs. The thigh is a little narrower than the straight jeans, the shin
a lot narrower, so the silhouette from the front shows a clear slit between the legs. Channel
`main` is the dark denim, `accent` the pale hem.
"""

from lib.lowerkit import leg_box

META = dict(
    id='jeans-slim', name='Slim jeans', category='bottom', tags=['jeans', 'trousers', 'casual', 'slim'],
    author='room310', licence='CC0-1.0', layer=1, patterns=['plain'],
    channels={'main': dict(label='Denim', default='#27324a', family='cloth'),
              'accent': dict(label='Hem', default='#8fa3bf', family='cloth')},
)


def build(ctx):
    main, accent = ctx.channel('main'), ctx.channel('accent')
    legs = ctx.part('legs')
    M = ctx.M_root
    td, s, t0 = ctx.td, ctx.s, ctx.t0
    for sx in (-1, 1):
        base = ctx.leg_x(sx)
        if ctx.seated:
            leg_box(legs, 'thigh%d' % sx, M, sx, base, -td / 2, td / 2 + 22 * s, 40.4, 49.8, main, inner=-0.8, outer=-0.6)
            leg_box(legs, 'shin%d' % sx, M, sx, base, td / 2 + 13.4 * s, td / 2 + 21.6 * s, 10, 42, main, inner=-0.9, outer=-0.9)
            leg_box(legs, 'hem%d' % sx, M, sx, base, td / 2 + 13.1 * s, td / 2 + 21.9 * s, 9.6, 12.8, accent, inner=-0.7, outer=-0.7, r=1.0)
        else:
            leg_box(legs, 'thigh%d' % sx, M, sx, base, -td / 2 + 1.6, td / 2 - 1.6, 27, t0 + 2, main, inner=-0.8, outer=-0.6)
            leg_box(legs, 'shin%d' % sx, M, sx, base, -td / 2 + 1.9, td / 2 - 1.9, 7, 28, main, inner=-0.9, outer=-0.9)
            leg_box(legs, 'hem%d' % sx, M, sx, base, -td / 2 + 1.7, td / 2 - 1.7, 6.6, 10.0, accent, inner=-0.7, outer=-0.7, r=1.0)
