"""Mini skirt: a short A-line skirt on a waistband, bare legs below it.

The `bottom` part owns the legs. Standing, a flared skirt (a rounded solid, 14 cm long) hangs from the
hips; seated, the skirt lies over both thighs as a flat lap with a wider front hem, so it never reaches
the chair or the shins. The legs below the hem are skin. Channel `main` is the cloth, `accent` the
waistband and the hem trim, `skin` the bare legs (bound to the character's skin).
"""

from lib.lowerkit import leg_box, loft

META = dict(
    id='skirt-mini', name='Mini skirt', category='bottom', tags=['skirt', 'mini', 'summer'],
    author='room310', licence='CC0-1.0', layer=1, patterns=['plain'],
    channels={'main': dict(label='Cloth', default='#b8404f', family='cloth'),
              'accent': dict(label='Trim', default='#f1e3d3', family='cloth'),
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
            leg_box(legs, 'skinthigh%d' % sx, M, sx, base, td / 2 + 8 * s, td / 2 + 23.5 * s, 40.6, 49.4, skin, inner=-0.4, outer=-0.4)
            leg_box(legs, 'skinshin%d' % sx, M, sx, base, td / 2 + 13.6 * s, td / 2 + 21.4 * s, 10, 42, skin, inner=-0.9, outer=-0.9)
        else:
            leg_box(legs, 'skinleg%d' % sx, M, sx, base, -td / 2 + 2.7, td / 2 - 2.7, 7, 34, skin, inner=-0.9, outer=-0.9)
    if ctx.seated:
        # the chair cushion is 51 cm high and ends 22 cm in front of the hips: the skirt has to reach past it
        legs.box('lap', (-tw / 2 - 1.8, -td / 2 - 1.2, 40.2), (tw / 2 + 1.8, td / 2 + 15.6 * s, 52.2), main, M=M, rv=3.0, rt=2.4, seg=1)
        legs.box('flare', (-tw / 2 - 3.6, td / 2 + 9.0 * s, 40.4), (tw / 2 + 3.6, td / 2 + 17.4 * s, 50.0), main, M=M, rv=2.0, seg=1)
        legs.box('trim', (-tw / 2 - 3.7, td / 2 + 17.4 * s, 40.4), (tw / 2 + 3.7, td / 2 + 18.8 * s, 49.6), accent, M=M)
    else:
        loft(legs, 'skirt', M, main, [(t0 + 1.0, 15.9, 9.4), (t0 - 2.0, 17.4, 10.8), (29.0, 24.0, 15.6)])
        loft(legs, 'trim', M, accent, [(29.6, 24.1, 15.7), (27.4, 24.3, 15.9)], caps=True)
        legs.box('band', (-tw / 2 - 0.9, -td / 2 - 0.9, t0 - 2.0), (tw / 2 + 0.9, td / 2 + 0.9, t0 + 1.2), accent, M=M, rv=2.8, seg=1)
