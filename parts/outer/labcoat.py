"""Lab coat: a white knee-length coat with broad lapels, a button front, a breast pocket and two hip pockets.

Shell 1.8 cm outside the body, closed, hem 6.5 cm below the hip plane (over the lap seated, clear of the knees), two big
lapels opening into a V, three buttons, three patch pockets. Sleeves 1.5 cm outside the arms with a plain cuff. Channel
`main` is the cotton, `shade` the lapels and pockets (one tone darker), `buttons` the buttons.
"""

from lib import topkit

META = dict(
    id='labcoat', name='Lab coat', category='outer', tags=['coat', 'lab', 'white', 'long', 'buttons', 'closed'],
    author='room310', licence='CC0-1.0', layer=2, patterns=['plain'],
    channels={
        'main': dict(label='Cotton', default='#f0f0eb', family='cloth'),
        'shade': dict(label='Lapels and pockets', default='#dcdcd5', family='cloth'),
        'buttons': dict(label='Buttons', default='#a9b4c4', family='cloth'),
    },
)


def build(ctx):
    main, shade, buttons = ctx.channel('main'), ctx.channel('shade'), ctx.channel('buttons')
    t0, t1, tw, td = ctx.t0, ctx.t1, ctx.tw, ctx.td
    o = 1.8
    lo, hi = topkit.outer_shell(ctx, main, o=o, z0=t0 - 6.5, rv=3.2)
    torso = ctx.part('torso')
    M = ctx.M_torso
    yf = hi[1]
    for sx in (-1, 1):
        pts = [(sx * 1.2, t1 + 0.8), (sx * 10.6, t1 + 0.8), (sx * 8.4, t1 - 5.2), (sx * 5.6, t1 - 16.0), (sx * 1.6, t1 - 16.0)]
        torso.prism('lapel%d' % sx, pts, yf - 0.05, yf + 0.45, shade, M=M)
        topkit.pocket(ctx, shade, sx * 8.6 - 3.4, sx * 8.6 + 3.4, t0 - 2.8, t0 + 3.2, yf, lift=0.4)
    topkit.pocket(ctx, shade, 5.0, 10.4, t1 - 15.0, t1 - 9.6, yf, lift=0.4)
    topkit.front_buttons(ctx, buttons, yf, [t1 - 18.5, t1 - 24.0, t0 - 2.0], x=0.6)
    torso.box('collar', (-tw / 2 + 5.0, -td / 2 - o, t1 - 1.2), (tw / 2 - 5.0, -td / 2 + 3.2, t1 + 2.8), shade, M=M, rv=1.5, seg=1)
    topkit.outer_arms(ctx, main, cuff=shade, cuff_h=1.2)
