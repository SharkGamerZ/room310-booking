"""Cable-knit sweater: a thick round-neck knit with vertical cables on the body and sleeves.

The torso and sleeves sample the atlas; the painter `sweater-cable` draws lighter cable columns with dark
valleys and a twist every few rows (sleeves run along the arm). Ribbed neck, hem and cuffs. Channel `main`
is the knit and the base of the cables, `trim` the rib, `skin` the hands.
"""

from lib import topkit

META = dict(
    id='sweater-cable', name='Cable-knit sweater', category='top',
    tags=['sweater', 'knit', 'cable', 'long-sleeve', 'crew-neck'],
    author='room310', licence='CC0-1.0', layer=1, patterns=['plain'],
    channels={
        'main': dict(label='Knit', default='#d9cfb8', family='cloth'),
        'trim': dict(label='Neck rib, hem, cuffs', default='#c3b79d', family='cloth'),
        'skin': dict(label='Skin', default='#e8b592', family='skin'),
    },
)


def build(ctx):
    trim, skin, atlas = ctx.channel('trim'), ctx.channel('skin'), ctx.atlas
    torso = ctx.part('torso')
    M = ctx.M_torso
    lo, hi = topkit.shell(ctx, atlas, o=0.85, rv=3.4, rt=3.6)
    torso.uv_box(atlas, topkit.UV_FACES, bounds=torso.last_bounds, faces=torso.last_faces)
    t1, tw = ctx.t1, ctx.tw
    torso.box('collar', (-tw / 2 + 5.8, lo[1] + 2.6, t1 - 2.2), (tw / 2 - 5.8, hi[1] + 0.2, t1 + 2.0), trim, M=M,
              rv=1.8, seg=1)
    torso.box('hem', (lo[0] - 0.12, lo[1] - 0.12, lo[2]), (hi[0] + 0.12, hi[1] + 0.12, lo[2] + 2.4), trim, M=M,
              rv=3.4, seg=1)
    topkit.arms(ctx, atlas, skin, cuff=trim, reach='long', pad=0.75, stripes=False, cuff_h=2.0)
    for sx in (-1, 1):
        arm = ctx.part('arm-l' if sx < 0 else 'arm-r')
        arm.uv_box(atlas, dict(front='sleeve', back='sleeve', side='sleeve', top='sleeve', bottom='sleeve'))
