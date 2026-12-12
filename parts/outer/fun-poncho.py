"""Poncho: a big striped blanket with a hole for the head, hanging over the shoulders and the arms.

Two panels (front and back, each 54 cm wide at the hem with a V point in front when standing) joined by a wide shoulder
yoke, a ring collar at the neck, and a broad accent stripe near the hem. The panels and the yoke are on the `legs`
node, because they are wider than the 2.2 cm outer layer band of the torso (the check allows only the collar there); standing
they reach to the hip bone, seated they are cut at the seat so they never sink into the thighs. Channels: `main` the
poncho, `stripe` the band near the hem and the collar.
"""

from lib.bands import rrect_band

META = dict(
    id='fun-poncho', name='Striped poncho', category='outer', tags=['poncho', 'blanket', 'cosy', 'fun'],
    author='room310', licence='CC0-1.0', layer=2, patterns=['plain'],
    channels={'main': dict(label='Poncho', default='#c8573a', family='cloth'),
              'stripe': dict(label='Stripe', default='#f2ebd8', family='cloth')},
)


def build(ctx):
    main, stripe = ctx.channel('main'), ctx.channel('stripe')
    t0, t1, tw, td = ctx.t0, ctx.t1, ctx.tw, ctx.td
    torso = ctx.part('torso')
    M = ctx.M_torso
    g = 2.2
    rrect_band(torso, 'collar', M, stripe, tw / 2 + g, td / 2 + g, 4.0 + g, t1 - 1.2, t1 + 3.4, lip=0, n=16)
    legs = ctx.part('legs')
    Mr = ctx.M_root
    zh = t0 + 3.0 if ctx.seated else t0 - 6.0
    tip = zh + (0.0 if ctx.seated else -3.0)
    shape = [(-12.0, t1 + 0.8), (12.0, t1 + 0.8), (27.0, t1 - 14.0), (27.0, zh + 6.0), (0.0, tip), (-27.0, zh + 6.0), (-27.0, t1 - 14.0)]
    legs.box('yoke', (-26.5, -td / 2 - 2.2, t1 - 1.0), (26.5, td / 2 + 2.2 + 1.2, t1 + 1.2), main, M=Mr, rv=2.0, seg=1)
    for name, y0, y1 in (('front', td / 2 + 2.2, td / 2 + 3.4), ('back', -td / 2 - 3.4, -td / 2 - 2.2)):
        legs.prism(name, shape, y0, y1, main, M=Mr)
        zb = zh + 7.0
        legs.prism(name + '-stripe', [(-26.6, zb), (26.6, zb), (26.6, zb + 4.4), (-26.6, zb + 4.4)], y0 - 0.15 if y0 < 0 else y0, y1 + (0.15 if y0 > 0 else 0.0), stripe, M=Mr)
