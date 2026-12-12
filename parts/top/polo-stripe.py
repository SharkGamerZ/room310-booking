"""Striped polo: a short-sleeve polo with a flat collar, a two-button placket and a wide chest stripe.

Shell 0.6 cm outside the body, two collar flaps and a back band, a placket with two buttons, a hem
band on the sleeves. The chest stripe is painted into the atlas by the painter `polo-stripe` (a band
across the chest and a ring on the upper sleeves). Channel `main` is the cloth, `stripe` the painted
stripe, `trim` the collar and the sleeve hems, `buttons` the buttons, `skin` the forearms and hands.
"""

from lib import topkit

META = dict(
    id='polo-stripe', name='Striped polo', category='top',
    tags=['polo', 'short-sleeve', 'collared', 'stripes'],
    author='room310', licence='CC0-1.0', layer=1, patterns=['plain'],
    channels={
        'main': dict(label='Cloth', default='#2f4f3e', family='cloth'),
        'stripe': dict(label='Chest stripe', default='#e8e2cf', family='cloth'),
        'trim': dict(label='Collar and sleeve hems', default='#e8e2cf', family='cloth'),
        'buttons': dict(label='Buttons', default='#1f2f26', family='cloth'),
        'skin': dict(label='Skin', default='#e8b592', family='skin'),
    },
)


def build(ctx):
    trim, skin, buttons = ctx.channel('trim'), ctx.channel('skin'), ctx.channel('buttons')
    atlas = ctx.atlas
    torso = ctx.part('torso')
    M = ctx.M_torso
    lo, hi = topkit.shell(ctx, atlas, o=0.6)
    torso.uv_box(atlas, topkit.UV_FACES, bounds=torso.last_bounds, faces=torso.last_faces)
    t1, tw, yf = ctx.t1, ctx.tw, hi[1]
    torso.box('nape', (-tw / 2 + 6.0, lo[1] - 0.1, t1 - 2.4), (tw / 2 - 6.0, lo[1] + 3.4, t1 + 1.9), trim, M=M,
              rv=1.4, seg=1)
    for sx in (-1, 1):
        pts = [(sx * 1.0, t1 + 1.7), (sx * 6.4, t1 + 1.4), (sx * 6.8, t1 - 1.9), (sx * 1.6, t1 - 3.4)]
        torso.prism('flap%d' % sx, pts, yf - 0.1, yf + 0.5, trim, M=M)
    torso.box('placket', (-1.5, yf - 0.1, t1 - 11.0), (1.5, yf + 0.4, t1 - 3.3), trim, M=M)
    for k in range(2):
        z = t1 - 5.8 - k * 3.2
        torso.box('btn%d' % k, (-0.6, yf + 0.4, z - 0.6), (0.6, yf + 0.8, z + 0.6), buttons, M=M)
    # the short sleeves take the painted atlas (ring stripe), the hem band the trim colour
    topkit.arms(ctx, atlas, skin, cuff=trim, hem=trim, reach='short', pad=0.5, stripes=False)
    for sx in (-1, 1):
        arm = ctx.part('arm-l' if sx < 0 else 'arm-r')
        arm.uv_box(atlas, dict(front='sleeve', back='sleeve', side='sleeve', top='sleeve', bottom='sleeve'))
