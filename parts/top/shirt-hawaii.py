"""Hawaiian shirt: a boxy short-sleeve camp shirt, loud floral print, an open camp collar showing the chest.

Shell 0.9 cm outside the body with wide short sleeves, two flat collar flaps laid open over a V of
bare chest and a few buttons low on the front. The print is painted into the atlas by the painter
`shirt-hawaii`: blossoms in `flower` with a `heart`, green `leaf` strokes, on the `main` ground.
Channel `trim` is the collar and the sleeve hems, `buttons` the buttons, `skin` the chest, forearms, hands.
"""

from lib import topkit

META = dict(
    id='shirt-hawaii', name='Hawaiian shirt', category='top',
    tags=['shirt', 'hawaii', 'short-sleeve', 'floral', 'print', 'camp-collar'],
    author='room310', licence='CC0-1.0', layer=1, patterns=['plain'],
    channels={
        'main': dict(label='Ground', default='#1f6f78', family='cloth'),
        'flower': dict(label='Blossoms', default='#f0a3b2', family='cloth'),
        'heart': dict(label='Blossom centre', default='#f4d35e', family='cloth'),
        'leaf': dict(label='Leaves', default='#7fc27a', family='cloth'),
        'trim': dict(label='Collar and sleeve hems', default='#174f56', family='cloth'),
        'buttons': dict(label='Buttons', default='#f1eee4', family='cloth'),
        'skin': dict(label='Skin', default='#e8b592', family='skin'),
    },
)


def build(ctx):
    trim, skin, buttons = ctx.channel('trim'), ctx.channel('skin'), ctx.channel('buttons')
    atlas = ctx.atlas
    torso = ctx.part('torso')
    M = ctx.M_torso
    lo, hi = topkit.shell(ctx, atlas, o=0.9, z0=ctx.t0 - 1.2, rv=3.6)
    torso.uv_box(atlas, topkit.UV_FACES, bounds=torso.last_bounds, faces=torso.last_faces)
    t1, tw, yf = ctx.t1, ctx.tw, hi[1]
    torso.box('nape', (-tw / 2 + 6.4, lo[1] - 0.1, t1 - 2.2), (tw / 2 - 6.4, lo[1] + 3.4, t1 + 1.9), trim, M=M,
              rv=1.2, seg=1)
    # chest left bare in a V between the collar flaps
    torso.prism('vskin', [(-4.6, t1 + 0.1), (4.6, t1 + 0.1), (0.0, t1 - 10.8)], yf - 0.1, yf + 0.4, skin, M=M)
    for sx in (-1, 1):
        pts = [(sx * 3.3, t1 + 1.9), (sx * 8.4, t1 + 1.3), (sx * 8.8, t1 - 2.6), (sx * 0.8, t1 - 10.8),
               (sx * 2.6, t1 - 2.6)]
        torso.prism('flap%d' % sx, pts, yf - 0.1, yf + 0.6, trim, M=M)
    for k in range(3):
        z = t1 - 14.0 - k * 5.4
        torso.box('btn%d' % k, (-0.6, yf, z - 0.6), (0.6, yf + 0.4, z + 0.6), buttons, M=M)
    topkit.arms(ctx, atlas, skin, cuff=trim, hem=trim, reach='short', pad=0.9)
    for sx in (-1, 1):
        arm = ctx.part('arm-l' if sx < 0 else 'arm-r')
        arm.uv_box(atlas, dict(front='sleeve', back='sleeve', side='sleeve', top='sleeve', bottom='sleeve'))
