"""Cardigan: a long open knit coat with a button band down each front edge and two patch pockets.

Shell 1.7 cm outside the body with a wide open front, hem 5 cm below the hip plane (it lies over the lap
seated), a shawl collar band round the neck, two pockets and a few buttons on the right band. Sleeves
1.5 cm outside the arms with ribbed cuffs. Channel `main` is the knit, `trim` the front bands, collar and
cuffs, `buttons` the buttons.
"""

from lib import topkit

META = dict(
    id='cardigan', name='Cardigan', category='outer', tags=['cardigan', 'knit', 'open', 'long'],
    author='room310', licence='CC0-1.0', layer=2, patterns=['plain'],
    channels={
        'main': dict(label='Knit', default='#9c8f77', family='cloth'),
        'trim': dict(label='Bands, collar, cuffs', default='#7d725e', family='cloth'),
        'buttons': dict(label='Buttons', default='#e4dccb', family='cloth'),
    },
)


def build(ctx):
    main, trim, buttons = ctx.channel('main'), ctx.channel('trim'), ctx.channel('buttons')
    t0, t1, tw, td = ctx.t0, ctx.t1, ctx.tw, ctx.td
    o = 1.7
    lo, hi = topkit.outer_shell(ctx, main, o=o, z0=t0 - 4.0, gap=4.2)
    torso = ctx.part('torso')
    M = ctx.M_torso
    yf = hi[1]
    for sx in (-1, 1):
        torso.box('band%d' % sx, (sx * 4.4 - 1.0, yf - 0.2, lo[2] + 0.2), (sx * 4.4 + 1.0, yf + 0.4, t1 + 0.6), trim,
                  M=M)
        topkit.pocket(ctx, trim, sx * 8.0 - 3.2, sx * 8.0 + 3.2, t0 + 0.5, t0 + 7.5, yf, lift=0.4)
    torso.box('collar', (-tw / 2 + 4.0, -td / 2 - o, t1 - 1.2), (tw / 2 - 4.0, -td / 2 + 3.4, t1 + 2.4), trim, M=M,
              rv=1.6, seg=1)
    topkit.front_buttons(ctx, buttons, yf + 0.4, [t1 - 5.0, t1 - 10.5, t1 - 16.0, t0 + 0.4], x=3.6)
    topkit.outer_arms(ctx, main, cuff=trim, cuff_h=2.0)
