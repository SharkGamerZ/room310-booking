"""Long dress: a fitted bodice with long sleeves and a wide skirt down to the ankle.

A one-piece: the part sits in the `bottom` slot and takes the `top` slot too (`occupies`), so it owns
the torso, both arms and the legs. Standing, a bell-shaped solid reaches the shoe tops; seated, the lap
runs into a solid block over the shins that ends 1 cm above the shoes, with a wider hem. Channel
`main` is the cloth, `accent` the sash and cuffs, `skin` the hands and ankles (bound to the skin).
"""

from lib.lowerkit import dress_arms, leg_box, loft

META = dict(
    id='dress-long', name='Long dress', category='bottom', tags=['dress', 'one-piece', 'long', 'formal'],
    author='room310', licence='CC0-1.0', layer=1, occupies=['top'], patterns=['plain'],
    channels={'main': dict(label='Cloth', default='#7a2c45', family='cloth'),
              'accent': dict(label='Sash', default='#d9b36a', family='cloth'),
              'skin': dict(label='Skin', default='#e8b592', family='skin')},
)


def build(ctx):
    main, accent, skin = ctx.channel('main'), ctx.channel('accent'), ctx.channel('skin')
    legs = ctx.part('legs')
    torso = ctx.part('torso')
    M = ctx.M_root
    td, s, t0, t1, tw = ctx.td, ctx.s, ctx.t0, ctx.t1, ctx.tw
    Mt = ctx.M_torso
    torso.box('bodice', (-tw / 2 - 0.7, -td / 2 - 0.7, t0), (tw / 2 + 0.7, td / 2 + 0.7, t1), main, M=Mt, rv=3.2, seg=1)
    torso.box('sash', (-tw / 2 - 0.95, -td / 2 - 0.95, t0 + 3.2), (tw / 2 + 0.95, td / 2 + 0.95, t0 + 7.4), accent, M=Mt)
    dress_arms(ctx, sleeve=main, skin=skin, long_sleeve=True, cuff=accent)
    for sx in (-1, 1):
        base = ctx.leg_x(sx)
        if ctx.seated:
            leg_box(legs, 'skinankle%d' % sx, M, sx, base, td / 2 + 14.5 * s, td / 2 + 20.5 * s, 8, 14, skin, inner=-2.0, outer=-2.0, r=0)
        else:
            leg_box(legs, 'skinankle%d' % sx, M, sx, base, -td / 2 + 3.2, td / 2 - 3.2, 6, 12, skin, inner=-2.2, outer=-2.0, r=0)
    if ctx.seated:
        legs.box('lap', (-tw / 2 - 1.8, -td / 2 - 1.2, 40.0), (tw / 2 + 1.8, td / 2 + 25.2 * s, 52.2), main, M=M, rv=3.0, seg=1)
        legs.box('block', (-tw / 2 - 2.6, td / 2 + 11.0 * s, 11.2), (tw / 2 + 2.6, td / 2 + 26.4 * s, 46.0), main, M=M, rv=2.4, seg=1)
        legs.box('hem', (-tw / 2 - 3.8, td / 2 + 10.4 * s, 11.2), (tw / 2 + 3.8, td / 2 + 27.2 * s, 16.4), main, M=M)
    else:
        loft(legs, 'skirt', M, main, [(t0 + 1.0, 15.9, 9.4), (t0 - 4.0, 18.2, 11.6), (26.0, 21.8, 14.2), (9.5, 25.0, 17.0)], n=12)
