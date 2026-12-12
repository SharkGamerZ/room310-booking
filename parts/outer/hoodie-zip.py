"""Zip hoodie: an open-front hooded sweatshirt with a bunched hood, a zip, a kangaroo pocket and ribbed hem and cuffs.

Shell 1.7 cm outside the body with a narrow front opening showing the top, a hood bunched behind the neck
(`hood`, deep enough to show from behind), a zip tape up each front edge, a pouch pocket low on the front and
ribbed hem and cuffs. Sleeves 1.5 cm outside the arms, no hands. Channel `main` is the cotton, `trim` the rib,
`zip` the tapes and puller.
"""

from lib import topkit

META = dict(
    id='hoodie-zip', name='Zip hoodie', category='outer',
    tags=['hoodie', 'jacket', 'casual', 'hooded', 'zip', 'open'],
    author='room310', licence='CC0-1.0', layer=2, patterns=['plain'],
    channels={
        'main': dict(label='Cotton', default='#5d6a7c', family='cloth'),
        'trim': dict(label='Rib hem and cuffs', default='#4b5666', family='cloth'),
        'zip': dict(label='Zip', default='#d8d8d0', family='cloth'),
    },
)


def build(ctx):
    main, trim, zipc = ctx.channel('main'), ctx.channel('trim'), ctx.channel('zip')
    t0, t1, td = ctx.t0, ctx.t1, ctx.td
    o = 1.7
    lo, hi = topkit.outer_shell(ctx, main, o=o, gap=2.4)
    torso = ctx.part('torso')
    M = ctx.M_torso
    torso.box('hem', (lo[0] - 0.2, lo[1] - 0.2, lo[2]), (hi[0] + 0.2, hi[1] + 0.2, lo[2] + 3.2), trim, M=M, rv=3.0,
              seg=1, cuts=[((-2.6, td / 2, lo[2] - 1), (2.6, td / 2 + o + 3, lo[2] + 4))])
    topkit.hood_back(ctx, main, o=o, rise=5.4, depth=4.6, half=8.5)
    for sx in (-1, 1):
        torso.box('tape%d' % sx, (sx * 2.5 - 0.5, hi[1] - 0.1, lo[2] + 1.0), (sx * 2.5 + 0.5, hi[1] + 0.35, t1 + 0.4),
                  zipc, M=M)
    topkit.pocket(ctx, trim, -8.0, 8.0, t0 + 1.8, t0 + 10.5, hi[1], lift=0.45)
    topkit.outer_arms(ctx, main, cuff=trim, cuff_h=2.2)
