"""Oversized tee: a boxy tee that is wide in the body, drops at the shoulder and ends below the hip.

The shell is 1.3 cm outside the body (the top band stops at 1.6) and hangs 3.4 cm below the hip plane,
long over the trousers; the sleeves are wide and end at the elbow. A thick crew rib round the neck.
Channel `main` is the cloth, `trim` the neck rib and the sleeve hems, `skin` the forearms and hands.
"""

from lib import topkit

META = dict(
    id='tee-oversized', name='Oversized tee', category='top', tags=['tee', 'short-sleeve', 'oversized', 'boxy'],
    author='room310', licence='CC0-1.0', layer=1, patterns=['plain'],
    channels={
        'main': dict(label='Cloth', default='#b9b2a2', family='cloth'),
        'trim': dict(label='Neck rib and hems', default='#a29b8b', family='cloth'),
        'skin': dict(label='Skin', default='#e8b592', family='skin'),
    },
)


def build(ctx):
    main, trim, skin = ctx.channel('main'), ctx.channel('trim'), ctx.channel('skin')
    torso = ctx.part('torso')
    M = ctx.M_torso
    o = 1.3
    lo, hi = topkit.shell(ctx, main, o=o, z0=ctx.t0 - 3.4, z1=ctx.t1 + 0.2, rv=4.0, rt=4.2)
    t1, tw = ctx.t1, ctx.tw
    torso.box('collar', (-tw / 2 + 5.8, lo[1] + 3.0, t1 - 2.4), (tw / 2 - 5.8, hi[1] + 0.1, t1 + 1.9), trim, M=M,
              rv=2.2, seg=1)
    topkit.arms(ctx, main, skin, cuff=trim, hem=trim, reach='elbow', pad=1.7)
