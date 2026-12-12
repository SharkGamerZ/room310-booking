"""Henley: a long-sleeve tee with a round neck band and a short button placket.

Shell 0.6 cm outside the body, long sleeves with a ribbed cuff, a collar band and a placket with
three buttons down the chest. Channel `main` is the cloth, `trim` the collar band, placket and cuffs,
`buttons` the buttons, `skin` the hands.
"""

from lib import topkit

META = dict(
    id='henley', name='Henley', category='top', tags=['henley', 'long-sleeve', 'placket', 'buttons'],
    author='room310', licence='CC0-1.0', layer=1, patterns=['plain'],
    channels={
        'main': dict(label='Cloth', default='#a9654a', family='cloth'),
        'trim': dict(label='Collar, placket, cuffs', default='#8a4f39', family='cloth'),
        'buttons': dict(label='Buttons', default='#e9e4d4', family='cloth'),
        'skin': dict(label='Skin', default='#e8b592', family='skin'),
    },
)


def build(ctx):
    main, trim, skin = ctx.channel('main'), ctx.channel('trim'), ctx.channel('skin')
    buttons = ctx.channel('buttons')
    torso = ctx.part('torso')
    M = ctx.M_torso
    lo, hi = topkit.shell(ctx, main, o=0.6)
    t1, tw, yf = ctx.t1, ctx.tw, hi[1]
    torso.box('collar', (-tw / 2 + 6.0, lo[1] + 3.0, t1 - 2.4), (tw / 2 - 6.0, yf + 0.4, t1 + 1.7), trim, M=M,
              rv=1.8, seg=1)
    torso.box('placket', (-1.9, yf - 0.1, t1 - 12.4), (1.9, yf + 0.45, t1 - 1.4), trim, M=M)
    for k in range(3):
        z = t1 - 4.2 - k * 3.2
        torso.box('btn%d' % k, (-0.7, yf + 0.45, z - 0.7), (0.7, yf + 0.9, z + 0.7), buttons, M=M)
    topkit.arms(ctx, main, skin, cuff=trim, reach='long', pad=0.5, cuff_h=1.7)
