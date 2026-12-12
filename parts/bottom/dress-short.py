"""Short dress: a fitted bodice with elbow sleeves and a flared skirt to mid-thigh, bare legs.

A one-piece: the part sits in the `bottom` slot and takes the `top` slot too (`occupies`), so it owns
the torso, both arms and the legs. Standing, the skirt is a flared solid from a sash at the waist;
seated, a lap over the thighs with a wider front hem. Channel `main` is the cloth, `accent` the sash
and the hem trim, `skin` the forearms, hands and legs (bound to the character's skin).
"""

from lib.lowerkit import dress_arms, leg_box, loft

META = dict(
    id='dress-short', name='Short dress', category='bottom', tags=['dress', 'one-piece', 'short', 'summer'],
    author='room310', licence='CC0-1.0', layer=1, occupies=['top'], patterns=['plain'],
    channels={'main': dict(label='Cloth', default='#2f8f8a', family='cloth'),
              'accent': dict(label='Sash', default='#f2d98a', family='cloth'),
              'skin': dict(label='Skin', default='#e8b592', family='skin')},
)


def build(ctx):
    main, accent, skin = ctx.channel('main'), ctx.channel('accent'), ctx.channel('skin')
    legs = ctx.part('legs')
    torso = ctx.part('torso')
    M = ctx.M_root
    td, s, t0, t1, tw = ctx.td, ctx.s, ctx.t0, ctx.t1, ctx.tw
    # bodice: a shell 0.7 cm outside the torso block (inside the 0.4 to 1.0 cm top band)
    Mt = ctx.M_torso
    torso.box('bodice', (-tw / 2 - 0.7, -td / 2 - 0.7, t0), (tw / 2 + 0.7, td / 2 + 0.7, t1), main, M=Mt, rv=3.2, seg=1)
    torso.box('sash', (-tw / 2 - 0.95, -td / 2 - 0.95, t0 + 3.2), (tw / 2 + 0.95, td / 2 + 0.95, t0 + 7.4), accent, M=Mt)
    dress_arms(ctx, sleeve=main, skin=skin, long_sleeve=False)
    for sx in (-1, 1):
        base = ctx.leg_x(sx)
        if ctx.seated:
            leg_box(legs, 'skinthigh%d' % sx, M, sx, base, td / 2 + 8 * s, td / 2 + 23.5 * s, 40.6, 49.4, skin, inner=-0.4, outer=-0.4, r=0)
            leg_box(legs, 'skinshin%d' % sx, M, sx, base, td / 2 + 13.6 * s, td / 2 + 21.4 * s, 10, 42, skin, inner=-0.9, outer=-0.9, r=0)
        else:
            leg_box(legs, 'skinleg%d' % sx, M, sx, base, -td / 2 + 2.7, td / 2 - 2.7, 7, 34, skin, inner=-0.9, outer=-0.9, r=0)
    if ctx.seated:
        # the chair cushion is 51 cm high and ends 22 cm in front of the hips: the skirt has to reach past it
        legs.box('lap', (-tw / 2 - 1.8, -td / 2 - 1.2, 40.2), (tw / 2 + 1.8, td / 2 + 15.6 * s, 52.2), main, M=M, rv=3.0, seg=1)
        legs.box('flare', (-tw / 2 - 3.6, td / 2 + 9.0 * s, 40.4), (tw / 2 + 3.6, td / 2 + 17.4 * s, 50.0), main, M=M)
        legs.box('trim', (-tw / 2 - 3.7, td / 2 + 17.4 * s, 40.4), (tw / 2 + 3.7, td / 2 + 18.8 * s, 49.6), accent, M=M)
    else:
        loft(legs, 'skirt', M, main, [(t0 + 1.0, 15.9, 9.4), (t0 - 2.0, 17.4, 10.8), (29.0, 24.0, 15.6)])
