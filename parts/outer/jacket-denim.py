"""Denim jacket: a trucker jacket with a pointed collar, two flap chest pockets, a button front and a waist hem band.

Shell 1.6 cm outside the body, closed, short; a pointed collar, a centre button placket, two chest pockets with
flaps, a hem band and cuffs one tone darker. Sleeves 1.5 cm outside the arms. Channel `main` is the denim,
`trim` the collar, bands and flaps (darker), `stitch` the contrast stitch on the placket, `buttons` the metal buttons.
"""

from lib import topkit

META = dict(
    id='jacket-denim', name='Denim jacket', category='outer',
    tags=['jacket', 'denim', 'trucker', 'buttons', 'closed'],
    author='room310', licence='CC0-1.0', layer=2, patterns=['plain'],
    channels={
        'main': dict(label='Denim', default='#587aa8', family='cloth'),
        'trim': dict(label='Collar, bands, flaps', default='#45628b', family='cloth'),
        'stitch': dict(label='Stitching', default='#d6a64a', family='cloth'),
        'buttons': dict(label='Buttons', default='#cfc7b4', family='cloth'),
    },
)


def build(ctx):
    main, trim, stitch, buttons = ctx.channel('main'), ctx.channel('trim'), ctx.channel('stitch'), ctx.channel('buttons')
    t0, t1, tw, td = ctx.t0, ctx.t1, ctx.tw, ctx.td
    o = 1.6
    lo, hi = topkit.outer_shell(ctx, main, o=o, z0=t0 - 1.0)
    torso = ctx.part('torso')
    M = ctx.M_torso
    yf = hi[1]
    torso.box('placket', (-1.6, yf - 0.1, lo[2] + 2.0), (1.6, yf + 0.3, t1 + 0.4), trim, M=M)
    torso.box('stitch', (-0.25, yf + 0.3, lo[2] + 2.0), (0.25, yf + 0.45, t1 - 1.0), stitch, M=M)
    for sx in (-1, 1):
        pts = [(sx * 1.2, t1 + 1.5), (sx * 6.8, t1 + 1.1), (sx * 7.6, t1 - 2.4), (sx * 2.2, t1 - 4.8)]
        torso.prism('collar%d' % sx, pts, yf - 0.05, yf + 0.55, trim, M=M)
        topkit.pocket(ctx, trim, sx * 8.4 - 3.4, sx * 8.4 + 3.4, t1 - 13.5, t1 - 8.0, yf, lift=0.45)
        topkit.pocket(ctx, main, sx * 8.4 - 3.0, sx * 8.4 + 3.0, t1 - 11.0, t1 - 8.4, yf + 0.45, lift=0.2)
    torso.box('nape', (-tw / 2 + 4.0, -td / 2 - o, t1 - 1.2), (tw / 2 - 4.0, -td / 2 + 3.0, t1 + 2.6), trim, M=M,
              rv=1.4, seg=1)
    torso.box('hem', (lo[0] - 0.2, lo[1] - 0.2, lo[2]), (hi[0] + 0.2, hi[1] + 0.2, lo[2] + 2.6), trim, M=M, rv=3.0, seg=1)
    topkit.front_buttons(ctx, buttons, yf + 0.3, [t1 - 7.2, t1 - 13.6, t1 - 20.0], size=0.6)
    topkit.outer_arms(ctx, main, cuff=trim, cuff_h=2.0)
