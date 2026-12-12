"""Midi skirt: a long, wide skirt to below the knee, shins and ankles bare.

The `bottom` part owns the legs. Standing, a bell-shaped solid hangs from the hips to 16 cm above the
floor; seated, a lap covers both thighs and a front panel drops past the knees, in front of the shins
(it stays 1 cm clear of them and ends well above the shoes). Channel `main` is the cloth, `accent`
the waistband, `skin` the bare lower legs (bound to the character's skin).
"""

from lib.lowerkit import leg_box, loft

META = dict(
    id='skirt-midi', name='Midi skirt', category='bottom', tags=['skirt', 'midi', 'long'],
    author='room310', licence='CC0-1.0', layer=1, patterns=['plain'],
    channels={'main': dict(label='Cloth', default='#3f6b55', family='cloth'),
              'accent': dict(label='Waistband', default='#e0cf9a', family='cloth'),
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
            leg_box(legs, 'skinshin%d' % sx, M, sx, base, td / 2 + 13.6 * s, td / 2 + 21.4 * s, 10, 42, skin, inner=-0.9, outer=-0.9)
        else:
            leg_box(legs, 'skinleg%d' % sx, M, sx, base, -td / 2 + 2.7, td / 2 - 2.7, 7, 20, skin, inner=-0.9, outer=-0.9)
    if ctx.seated:
        legs.box('lap', (-tw / 2 - 1.8, -td / 2 - 1.2, 40.0), (tw / 2 + 1.8, td / 2 + 25.2 * s, 52.2), main, M=M, rv=3.0, rt=2.4, seg=1)
        legs.box('panel', (-tw / 2 - 3.0, td / 2 + 22.4 * s, 28.0), (tw / 2 + 3.0, td / 2 + 26.4 * s, 47.0), main, M=M, rv=2.0, seg=1)
        legs.box('trim', (-tw / 2 - 3.1, td / 2 + 22.4 * s, 28.0), (tw / 2 + 3.1, td / 2 + 26.5 * s, 29.6), accent, M=M)
    else:
        loft(legs, 'skirt', M, main, [(t0 + 1.0, 15.9, 9.4), (t0 - 3.0, 18.0, 11.4), (30.0, 21.2, 13.6), (16.0, 23.6, 15.6)], n=16)
        legs.box('band', (-tw / 2 - 0.9, -td / 2 - 0.9, t0 - 2.0), (tw / 2 + 0.9, td / 2 + 0.9, t0 + 1.2), accent, M=M, rv=2.8, seg=1)
