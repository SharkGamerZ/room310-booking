"""Sport shorts: short flared running shorts with a pale waistband and a contrast hem.

The `bottom` part owns the legs: the shorts end at mid-thigh, the rest of the leg is skin. The
waistband and the hem trim are the second colour. Channel `main` is the cloth, `accent` the
waistband and hem trim, `skin` the bare leg (bound to the character's skin).
"""

from lib.lowerkit import leg_box

META = dict(
    id='shorts-sport', name='Sport shorts', category='bottom', tags=['shorts', 'sport', 'summer'],
    author='room310', licence='CC0-1.0', layer=1, patterns=['plain'],
    channels={'main': dict(label='Cloth', default='#1d4a8a', family='cloth'),
              'accent': dict(label='Trim', default='#f2f0e8', family='cloth'),
              'skin': dict(label='Skin', default='#e8b592', family='skin')},
)


def build(ctx):
    main, accent, skin = ctx.channel('main'), ctx.channel('accent'), ctx.channel('skin')
    legs = ctx.part('legs')
    M = ctx.M_root
    td, s, t0, tw = ctx.td, ctx.s, ctx.t0, ctx.tw
    for sx in (-1, 1):
        base = ctx.leg_x(sx)
        if ctx.seated:
            leg_box(legs, 'skinthigh%d' % sx, M, sx, base, td / 2 + 8 * s, td / 2 + 23.5 * s, 40.6, 49.4, skin, inner=-0.4, outer=-0.4, r=0)
            leg_box(legs, 'skinshin%d' % sx, M, sx, base, td / 2 + 13.6 * s, td / 2 + 21.4 * s, 10, 42, skin, inner=-0.9, outer=-0.9, r=0)
            leg_box(legs, 'thigh%d' % sx, M, sx, base, -td / 2 - 0.4, td / 2 + 10.6 * s, 39.6, 51.0, main, inner=0.3, outer=1.2)
            leg_box(legs, 'flare%d' % sx, M, sx, base, td / 2 + 7.0 * s, td / 2 + 13.8 * s, 39.2, 50.6, main, inner=0.3, outer=2.4)
            leg_box(legs, 'hem%d' % sx, M, sx, base, td / 2 + 13.6 * s, td / 2 + 15.0 * s, 39.4, 50.4, accent, inner=0.4, outer=2.6, r=0)
        else:
            leg_box(legs, 'skinleg%d' % sx, M, sx, base, -td / 2 + 2.7, td / 2 - 2.7, 7, 31, skin, inner=-0.9, outer=-0.9, r=0)
            leg_box(legs, 'thigh%d' % sx, M, sx, base, -td / 2 + 0.4, td / 2 - 0.4, 36, t0 + 2.2, main, inner=0.3, outer=1.2)
            leg_box(legs, 'flare%d' % sx, M, sx, base, -td / 2 - 0.6, td / 2 + 0.6, 28.5, 37, main, inner=0.3, outer=2.6)
            leg_box(legs, 'hem%d' % sx, M, sx, base, -td / 2 - 0.9, td / 2 + 0.9, 28.2, 31.4, accent, inner=0.4, outer=2.8, r=0)
    band_z = (46.4, 50.6) if ctx.seated else (t0 - 2.6, t0 + 1.4)
    legs.box('band', (-tw / 2 - 0.9, -td / 2 - 0.9, band_z[0]), (tw / 2 + 0.9, td / 2 + 0.9, band_z[1]), accent, M=M,
             rv=2.6, seg=1)
