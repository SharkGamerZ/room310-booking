"""Pleated skirt: a knee-length skirt of alternating light and dark folds.

The `bottom` part owns the legs. Standing, twelve wedge slabs round the hips alternate between the two
colours and every other one is pulled in at the hem, so the pixel pass draws folds. Seated, five
strips across the lap alternate the same way. The legs below are skin. Channel `main` is the light
fold, `accent` the dark fold and the waistband, `skin` the bare legs (bound to the character's skin).
"""

from lib.lowerkit import leg_box, pleats

META = dict(
    id='skirt-pleated', name='Pleated skirt', category='bottom', tags=['skirt', 'pleated', 'school'],
    author='room310', licence='CC0-1.0', layer=1, patterns=['plain'],
    channels={'main': dict(label='Light fold', default='#6a4a8c', family='cloth'),
              'accent': dict(label='Dark fold', default='#3a2755', family='cloth'),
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
            leg_box(legs, 'skinthigh%d' % sx, M, sx, base, td / 2 + 10 * s, td / 2 + 23.5 * s, 40.6, 49.4, skin, inner=-0.4, outer=-0.4, r=0)
            leg_box(legs, 'skinshin%d' % sx, M, sx, base, td / 2 + 13.6 * s, td / 2 + 21.4 * s, 10, 42, skin, inner=-0.9, outer=-0.9, r=0)
        else:
            leg_box(legs, 'skinleg%d' % sx, M, sx, base, -td / 2 + 2.7, td / 2 - 2.7, 7, 28, skin, inner=-0.9, outer=-0.9, r=0)
    if ctx.seated:
        strips = 5
        w = (tw + 3.6) / strips
        for i in range(strips):
            x0 = -tw / 2 - 1.8 + i * w
            group = main if i % 2 == 0 else accent
            top = 52.2 if i % 2 == 0 else 51.6
            legs.box('lap%d' % i, (x0, -td / 2 - 1.2, 40.2), (x0 + w, td / 2 + 15.6 * s, top), group, M=M)
            legs.box('fold%d' % i, (x0 - (0.9 if i == 0 else 0.0), td / 2 + 9.0 * s, 40.8),
                     (x0 + w + (0.9 if i == strips - 1 else 0.0), td / 2 + 18.4 * s, 49.6 if i % 2 == 0 else 49.0), group, M=M)
    else:
        pleats(legs, 'pleat', M, [main, accent], [(t0 + 1.0, 15.9, 9.4), (26.0, 24.0, 16.0)], n=12)
        legs.box('band', (-tw / 2 - 0.9, -td / 2 - 0.9, t0 - 2.0), (tw / 2 + 0.9, td / 2 + 0.9, t0 + 1.2), accent, M=M, rv=2.8, seg=1)
