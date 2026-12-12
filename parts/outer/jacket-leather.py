"""Leather jacket: a close black biker jacket with broad lapels, a slanted zip and a belted hem.

Shell 1.6 cm outside the body, closed, short (hem at the hip plane); two broad folded lapels in a lighter
leather, a slanted zip tape from the collar to the left hip, a hem belt band and zipped cuffs. Sleeves
1.5 cm outside the arms. Channel `main` is the leather, `lapel` the lapels and collar, `zip` the metal.
"""

from lib import topkit

META = dict(
    id='jacket-leather', name='Leather jacket', category='outer',
    tags=['jacket', 'leather', 'biker', 'zip', 'closed'],
    author='room310', licence='CC0-1.0', layer=2, patterns=['plain'],
    channels={
        'main': dict(label='Leather', default='#2a2623', family='cloth'),
        'lapel': dict(label='Lapels and collar', default='#3d3733', family='cloth'),
        'zip': dict(label='Zip and studs', default='#b9b6ae', family='cloth'),
    },
)


def build(ctx):
    main, lapel, zipc = ctx.channel('main'), ctx.channel('lapel'), ctx.channel('zip')
    t0, t1, tw, td = ctx.t0, ctx.t1, ctx.tw, ctx.td
    o = 1.6
    lo, hi = topkit.outer_shell(ctx, main, o=o, z0=t0 - 1.2)
    torso = ctx.part('torso')
    M = ctx.M_torso
    yf = hi[1]
    for sx in (-1, 1):
        pts = [(sx * 2.0, t1 + 0.7), (sx * 10.2, t1 + 0.7), (sx * 9.0, t1 - 5.0), (sx * 4.6, t1 - 13.0), (sx * 2.6, t1 - 6.0)]
        torso.prism('lapel%d' % sx, pts, yf - 0.05, yf + 0.5, lapel, M=M)
    # the slanted zip: a thin tape from the neck to the left hip, built as a chain of short boxes
    for k in range(6):
        x = -1.2 - k * 1.5
        z = t1 - 13.0 - k * 4.0
        torso.box('zip%d' % k, (x - 0.5, yf - 0.1, z - 1.1), (x + 0.5, yf + 0.4, z + 1.9), zipc, M=M)
    torso.box('belt', (lo[0] - 0.2, lo[1] - 0.2, lo[2]), (hi[0] + 0.2, hi[1] + 0.2, lo[2] + 2.8), lapel, M=M, rv=3.0,
              seg=1)
    torso.box('collar', (-tw / 2 + 4.0, -td / 2 - o, t1 - 1.2), (tw / 2 - 4.0, -td / 2 + 3.2, t1 + 2.8), lapel, M=M,
              rv=1.5, seg=1)
    topkit.outer_arms(ctx, main, cuff=lapel, cuff_h=2.2)
