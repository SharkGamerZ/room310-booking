"""Windbreaker: a light zip jacket with a colour-blocked chest and shoulder panel, a high collar and an elastic hem.

Shell 1.6 cm outside the body, closed, ends at the hip plane. A contrasting yoke panel across the chest and shoulders
(a thin plate on the shell), a standing collar, a centre zip and a hem band. Sleeves 1.5 cm outside the arms, elastic
cuffs. Channel `main` is the nylon, `panel` the yoke (also a stripe down each sleeve), `trim` the collar, hem and cuffs,
`zip` the tape.
"""

from lib import topkit

META = dict(
    id='windbreaker', name='Windbreaker', category='outer', tags=['jacket', 'windbreaker', 'sport', 'zip', 'closed'],
    author='room310', licence='CC0-1.0', layer=2, patterns=['plain'],
    channels={
        'main': dict(label='Nylon', default='#2f7f8f', family='cloth'),
        'panel': dict(label='Chest panel', default='#e8e4d8', family='cloth'),
        'trim': dict(label='Collar, hem, cuffs', default='#22535c', family='cloth'),
        'zip': dict(label='Zip', default='#d2d0c6', family='cloth'),
    },
)


def build(ctx):
    main, panel, trim, zipc = ctx.channel('main'), ctx.channel('panel'), ctx.channel('trim'), ctx.channel('zip')
    t0, t1, tw, td = ctx.t0, ctx.t1, ctx.tw, ctx.td
    o = 1.6
    lo, hi = topkit.outer_shell(ctx, main, o=o, z0=t0 - 1.0)
    torso = ctx.part('torso')
    M = ctx.M_torso
    yf = hi[1]
    torso.box('yoke', (lo[0] - 0.12, lo[1] - 0.12, t1 - 12.5), (hi[0] + 0.12, hi[1] + 0.12, t1 + 0.9), panel, M=M, rv=3.2,
              rt=3.2, seg=1, cuts=[((-2.4, yf - 0.3, t1 - 13), (2.4, yf + 2, t1 + 2))])
    torso.box('collar', (-tw / 2 + 4.4, lo[1] + 1.2, t1 - 1.4), (tw / 2 - 4.4, yf - 0.2, t1 + 3.6), trim, M=M, rv=2.0, rt=1.2, seg=1,
              cuts=[((-3.0, 0.5, t1 + 0.5), (3.0, yf + 1.0, t1 + 5.0))])
    torso.box('hem', (lo[0] - 0.15, lo[1] - 0.15, lo[2]), (hi[0] + 0.15, hi[1] + 0.15, lo[2] + 2.0), trim, M=M, rv=3.0, seg=1)
    torso.box('tape', (-0.45, yf - 0.05, lo[2] + 1.4), (0.45, yf + 0.4, t1 + 3.2), zipc, M=M)
    topkit.outer_arms(ctx, main, cuff=trim, cuff_h=2.0)
