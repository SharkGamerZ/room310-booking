"""Bermuda shorts: wide knee-length shorts with a hem band and bare shins.

The `bottom` part owns the legs: the shorts cover the thigh to the knee, the shin below is skin.
The hem band is a darker step of the cloth. Channel `main` is the cloth, `accent` the hem band,
`skin` the bare lower leg (bound to the character's skin).
"""

from lib.lowerkit import leg_box

META = dict(
    id='shorts-bermuda', name='Bermuda shorts', category='bottom', tags=['shorts', 'casual', 'summer'],
    author='room310', licence='CC0-1.0', layer=1, patterns=['plain'],
    channels={'main': dict(label='Cloth', default='#6a7a4e', family='cloth'),
              'accent': dict(label='Hem', default='#4f5c39', family='cloth'),
              'skin': dict(label='Skin', default='#e8b592', family='skin')},
)


def build(ctx):
    main, accent, skin = ctx.channel('main'), ctx.channel('accent'), ctx.channel('skin')
    legs = ctx.part('legs')
    M = ctx.M_root
    td, s, t0 = ctx.td, ctx.s, ctx.t0
    for sx in (-1, 1):
        base = ctx.leg_x(sx)
        if ctx.seated:
            leg_box(legs, 'skinthigh%d' % sx, M, sx, base, td / 2 + 12 * s, td / 2 + 23.5 * s, 40.6, 49.4, skin, inner=-0.4, outer=-0.4)
            leg_box(legs, 'skinshin%d' % sx, M, sx, base, td / 2 + 13.6 * s, td / 2 + 21.4 * s, 10, 42, skin, inner=-0.9, outer=-0.9)
            leg_box(legs, 'thigh%d' % sx, M, sx, base, -td / 2 - 0.4, td / 2 + 19.2 * s, 39.6, 51.0, main, inner=0.3, outer=1.4)
            leg_box(legs, 'hem%d' % sx, M, sx, base, td / 2 + 16.4 * s, td / 2 + 19.6 * s, 39.2, 51.2, accent, inner=0.4, outer=1.6)
        else:
            leg_box(legs, 'skinleg%d' % sx, M, sx, base, -td / 2 + 2.7, td / 2 - 2.7, 7, 24, skin, inner=-0.9, outer=-0.9)
            leg_box(legs, 'thigh%d' % sx, M, sx, base, -td / 2 + 0.4, td / 2 - 0.4, 22.5, t0 + 2.2, main, inner=0.3, outer=1.4)
            leg_box(legs, 'hem%d' % sx, M, sx, base, -td / 2 + 0.2, td / 2 - 0.2, 20.6, 24.6, accent, inner=0.4, outer=1.6)
