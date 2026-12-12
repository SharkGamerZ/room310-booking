"""Bomber jacket: a short, rounded flight jacket with ribbed collar, hem and cuffs, a front zip and a sleeve pocket.

Shell 1.9 cm outside the body, closed, ending at the waist (hem at the hip plane), a rib collar, a rib hem band, a zip tape
down the middle and small zipped pockets on the upper sleeves. Sleeves 1.5 cm outside the arms with rib cuffs. Channel
`main` is the nylon, `rib` the collar, hem and cuffs, `zip` the tape, `lining` the inner colour on the sleeve pocket flaps.
"""

from lib import topkit

META = dict(
    id='bomber', name='Bomber jacket', category='outer', tags=['jacket', 'bomber', 'zip', 'closed', 'short'],
    author='room310', licence='CC0-1.0', layer=2, patterns=['plain'],
    channels={
        'main': dict(label='Nylon', default='#4c5c3b', family='cloth'),
        'rib': dict(label='Rib collar, hem, cuffs', default='#2f3a26', family='cloth'),
        'zip': dict(label='Zip', default='#c9c6bb', family='cloth'),
        'lining': dict(label='Sleeve pocket', default='#e0782e', family='cloth'),
    },
)


def build(ctx):
    main, rib, zipc, lining = ctx.channel('main'), ctx.channel('rib'), ctx.channel('zip'), ctx.channel('lining')
    t0, t1, tw, td = ctx.t0, ctx.t1, ctx.tw, ctx.td
    o = 1.9
    lo, hi = topkit.outer_shell(ctx, main, o=o, z0=t0 - 1.0, rv=3.6, rt=3.6)
    torso = ctx.part('torso')
    M = ctx.M_torso
    yf = hi[1]
    torso.box('collar', (-tw / 2 + 4.6, lo[1] + 2.0, t1 - 1.6), (tw / 2 - 4.6, yf, t1 + 2.9), rib, M=M, rv=2.0, rt=1.6, seg=1)
    torso.box('hem', (lo[0] - 0.2, lo[1] - 0.2, lo[2]), (hi[0] + 0.2, hi[1] + 0.2, lo[2] + 3.0), rib, M=M, rv=3.6, seg=1)
    torso.box('tape', (-0.5, yf - 0.05, lo[2] + 2.0), (0.5, yf + 0.4, t1 + 0.4), zipc, M=M)
    topkit.outer_arms(ctx, main, cuff=rib, cuff_h=2.4, infl=1.7)
    # a small flight pocket on the outside of each upper arm
    for sx in (-1, 1):
        arm = ctx.part('arm-l' if sx < 0 else 'arm-r')
        xo = ctx.arm_x(sx)
        aw = ctx.aw + 2 * 1.7
        Ma = ctx.M_arm(sx)
        if ctx.seated:
            z0, z1 = min(77, t1 - 6) + 0.8, t1 - 1.0
        else:
            z1 = t1 - 0.8
            z0 = z1 - 6.0
        arm.box('pk%d' % sx, (xo + sx * (aw / 2 - 0.1), -1.8, z0), (xo + sx * (aw / 2 + 0.45), 1.8, z1), lining, M=Ma)
