"""Leggings: skin-tight legs with a wide stretch waistband and a bright stripe on the outer seam.

The `bottom` part owns the legs. They are the narrowest legs of the library, so the slit between them
shows from the front, and the stripe runs from the waistband to the ankle on the outside. Channel
`main` is the stretch cloth, `accent` the waistband and stripe.
"""

from lib.lowerkit import leg_box

META = dict(
    id='leggings', name='Leggings', category='bottom', tags=['leggings', 'sport', 'tight'],
    author='room310', licence='CC0-1.0', layer=1, patterns=['plain'],
    channels={'main': dict(label='Cloth', default='#1d1f26', family='cloth'),
              'accent': dict(label='Stripe', default='#c24d7e', family='cloth')},
)


def build(ctx):
    main, accent = ctx.channel('main'), ctx.channel('accent')
    legs = ctx.part('legs')
    M = ctx.M_root
    td, s, t0, tw = ctx.td, ctx.s, ctx.t0, ctx.tw
    for sx in (-1, 1):
        base = ctx.leg_x(sx)
        if ctx.seated:
            leg_box(legs, 'thigh%d' % sx, M, sx, base, -td / 2 + 0.4, td / 2 + 22 * s, 40.6, 49.4, main, inner=-1.0, outer=-0.8)
            leg_box(legs, 'shin%d' % sx, M, sx, base, td / 2 + 13.6 * s, td / 2 + 21.4 * s, 10, 42, main, inner=-1.0, outer=-1.0)
            leg_box(legs, 'stripe%d' % sx, M, sx, base, td / 2 + 4 * s, td / 2 + 20.5 * s, 41.2, 48.8, accent, inner=-12.6, outer=-0.5, r=0.4)
        else:
            leg_box(legs, 'thigh%d' % sx, M, sx, base, -td / 2 + 2.0, td / 2 - 2.0, 26, t0 + 2, main, inner=-1.0, outer=-0.8)
            leg_box(legs, 'shin%d' % sx, M, sx, base, -td / 2 + 2.2, td / 2 - 2.2, 7, 27, main, inner=-1.0, outer=-1.0)
            leg_box(legs, 'stripe%d' % sx, M, sx, base, -1.2, 1.2, 8.0, t0 + 1.0, accent, inner=-12.6, outer=-0.3, r=0.4)
    band_z = (46.0, 51.0) if ctx.seated else (t0 - 3.4, t0 + 1.6)
    legs.box('band', (-tw / 2 - 0.8, -td / 2 - 0.8, band_z[0]), (tw / 2 + 0.8, td / 2 + 0.8, band_z[1]), accent, M=M,
             rv=2.6, seg=1)
