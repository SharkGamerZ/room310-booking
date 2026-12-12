"""Chinos: straight light trousers, cropped at the ankle with a rolled cuff and a bare ankle under it.

The `bottom` part owns the legs. The cuff is a band of the second colour, the ankle between cuff and
shoe is skin, which is what separates chinos from jeans at room size. Channel `main` is the cloth,
`accent` the cuff, `skin` the ankle (bound to the character's skin).
"""

from lib.lowerkit import leg_box

META = dict(
    id='chinos', name='Chinos', category='bottom', tags=['trousers', 'chinos', 'casual', 'cropped'],
    author='room310', licence='CC0-1.0', layer=1, patterns=['plain'],
    channels={'main': dict(label='Cloth', default='#c9a96e', family='cloth'),
              'accent': dict(label='Cuff', default='#e8d6a6', family='cloth'),
              'skin': dict(label='Ankle', default='#e8b592', family='skin')},
)


def build(ctx):
    main, accent, skin = ctx.channel('main'), ctx.channel('accent'), ctx.channel('skin')
    legs = ctx.part('legs')
    M = ctx.M_root
    td, s, t0 = ctx.td, ctx.s, ctx.t0
    for sx in (-1, 1):
        base = ctx.leg_x(sx)
        if ctx.seated:
            leg_box(legs, 'thigh%d' % sx, M, sx, base, -td / 2, td / 2 + 23 * s, 40, 50, main, outer=0.4)
            leg_box(legs, 'shin%d' % sx, M, sx, base, td / 2 + 13.2 * s, td / 2 + 21.8 * s, 21, 42, main, inner=-0.6, outer=-0.2)
            leg_box(legs, 'cuff%d' % sx, M, sx, base, td / 2 + 12.8 * s, td / 2 + 22.2 * s, 18.4, 22.8, accent, inner=-0.3, outer=0.2, r=1.0)
            leg_box(legs, 'ankle%d' % sx, M, sx, base, td / 2 + 14.5 * s, td / 2 + 20.5 * s, 9, 19.4, skin, inner=-2.2, outer=-2.0, r=0.8)
        else:
            leg_box(legs, 'thigh%d' % sx, M, sx, base, -td / 2 + 1.3, td / 2 - 1.3, 27, t0 + 2, main, outer=0.4)
            leg_box(legs, 'shin%d' % sx, M, sx, base, -td / 2 + 1.9, td / 2 - 1.9, 16, 28, main, inner=-0.6, outer=-0.2)
            leg_box(legs, 'cuff%d' % sx, M, sx, base, -td / 2 + 1.5, td / 2 - 1.5, 13.4, 17.8, accent, inner=-0.3, outer=0.2, r=1.0)
            leg_box(legs, 'ankle%d' % sx, M, sx, base, -td / 2 + 3.2, td / 2 - 3.2, 6, 14.0, skin, inner=-2.2, outer=-2.0, r=0.8)
