"""Open jacket: a shell round the torso with a gap down the front, long sleeves and ribbed hem and cuffs.

A shell 1.7 cm outside the `top` torso block (the outer layer band is 1.2 to 2.2 cm) and sleeves
1.5 cm outside the tee's arms, so it never z-fights the shirt under it. The front gap shows the
top. It owns no hands: the `top` part's hands come out of the cuffs. Channel `main` is the cloth,
`accent` the hem and the cuffs.
"""

from lib.mesh import rbx

META = dict(
    id='jacket-open', name='Open jacket', category='outer', tags=['jacket', 'casual', 'open'],
    author='room310', licence='CC0-1.0', layer=2, patterns=['plain'],
    channels={'main': dict(label='Cloth', default='#3f5f46', family='cloth'),
              'accent': dict(label='Hem and cuffs', default='#e9e6dc', family='cloth')},
)

INFLATE = 1.5


def build(ctx):
    main, accent = ctx.channel('main'), ctx.channel('accent')
    t0, t1, tw, td = ctx.t0, ctx.t1, ctx.tw, ctx.td
    torso = ctx.part('torso')
    M = ctx.M_torso
    o = 1.7
    front_gap = ((-3.0, td / 2, t0 - 5), (3.0, td / 2 + 5, t1 + 3))
    torso.box('shell', (-tw / 2 - o, -td / 2 - o, t0 - 2.0), (tw / 2 + o, td / 2 + o, t1 + 0.8), main, M=M,
              rv=3, rt=3, seg=1, cuts=[front_gap])
    torso.box('hem', (-tw / 2 - o - 0.2, -td / 2 - o - 0.2, t0 - 2.0), (tw / 2 + o + 0.2, td / 2 + o + 0.2, t0 + 1.0),
              accent, M=M, rv=3, seg=1, cuts=[((-3.2, td / 2, t0 - 5), (3.2, td / 2 + 5, t1 + 3))])
    # a standing collar behind the neck
    torso.box('collar', (-tw / 2 + 5, -td / 2 - o, t1 - 1.0), (tw / 2 - 5, -td / 2 + 3.5, t1 + 3.2), main, M=M,
              rv=1.5, seg=1)
    aw = ctx.aw + 2 * INFLATE
    for sx in (-1, 1):
        arm = ctx.part('arm-l' if sx < 0 else 'arm-r')
        xo = ctx.arm_x(sx)
        Ma = ctx.M_arm(sx)
        if ctx.seated:
            fz = ctx.armZ - 76.5
            z_elbow = min(77, t1 - 6)
            rbx(arm, 'ua%d' % sx, Ma, (xo - aw / 2, -aw / 2, z_elbow - 0.5), (xo + aw / 2, aw / 2 + 2, t1 + 0.3),
                main, r=2, rt=3)
            arm.box('fa%d' % sx, (xo - aw / 2, -aw / 2 + 1, 76.5 + fz - INFLATE), (xo + aw / 2, 26.0, 76.5 + fz + ctx.aw + INFLATE),
                    main, M=Ma, rv=1.2, seg=1)
            arm.box('cuff%d' % sx, (xo - aw / 2 - 0.2, 24.4, 76.5 + fz - INFLATE - 0.2),
                    (xo + aw / 2 + 0.2, 26.6, 76.5 + fz + ctx.aw + INFLATE + 0.2), accent, M=Ma)
        else:
            zlo, zhi = t1 - ctx.th * 0.85, t1 + 0.3
            rbx(arm, 'ua%d' % sx, Ma, (xo - aw / 2, -aw / 2, zlo + 1.6), (xo + aw / 2, aw / 2, zhi), main, r=2, rt=3)
            arm.box('cuff%d' % sx, (xo - aw / 2 - 0.2, -aw / 2 - 0.2, zlo), (xo + aw / 2 + 0.2, aw / 2 + 0.2, zlo + 1.8),
                    accent, M=Ma, rv=1.0, seg=1)
