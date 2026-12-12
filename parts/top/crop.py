"""Crop top: a short, close-fitting tee that ends at the ribs and leaves the midriff bare.

A skin torso block carries the bare belly; the shell sits 0.5 cm outside it from the lower ribs up,
with short sleeves and a crew rib. Channel `main` is the cloth, `trim` the neck rib, hem band and
sleeve hems, `skin` the midriff, the forearms and the hands.
"""

from lib import topkit

META = dict(
    id='crop', name='Crop top', category='top', tags=['crop', 'short-sleeve', 'fitted'],
    author='room310', licence='CC0-1.0', layer=1, patterns=['plain'],
    channels={
        'main': dict(label='Cloth', default='#d9768f', family='cloth'),
        'trim': dict(label='Neck rib, hem band, sleeve hems', default='#b5546e', family='cloth'),
        'skin': dict(label='Skin', default='#e8b592', family='skin'),
    },
)


def build(ctx):
    main, trim, skin = ctx.channel('main'), ctx.channel('trim'), ctx.channel('skin')
    torso = ctx.part('torso')
    M = ctx.M_torso
    tw, td, t0, t1, th = ctx.tw, ctx.td, ctx.t0, ctx.t1, ctx.th
    torso.box('bare', (-tw / 2, -td / 2, t0), (tw / 2, td / 2, t1), skin, M=M, rv=3.0, rt=3.0, seg=1)
    hem = t0 + th * 0.47
    lo, hi = topkit.shell(ctx, main, o=0.5, z0=hem)
    torso.box('hemband', (lo[0] - 0.12, lo[1] - 0.12, hem), (hi[0] + 0.12, hi[1] + 0.12, hem + 1.3), trim, M=M,
              rv=3.2, seg=1)
    torso.box('collar', (-tw / 2 + 6.2, lo[1] + 3.0, t1 - 2.3), (tw / 2 - 6.2, hi[1] + 0.35, t1 + 1.5), trim, M=M,
              rv=1.4, seg=1)
    topkit.arms(ctx, main, skin, cuff=trim, hem=trim, reach='short', pad=0.45)
