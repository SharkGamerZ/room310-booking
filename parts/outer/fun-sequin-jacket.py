"""Sequin jacket: a short open jacket covered in big shiny squares, like a disco ball with sleeves.

The same cut as the open jacket (a shell 1.7 cm off the torso block, a gap down the front, long sleeves) with a checkerboard
of 6.4 cm squares in a second, brighter colour on the front, the back and the shoulders, a bright hem and cuffs.
The squares are flat blocks (no painted print) and glint in the pixel pass because every one faces the light a little
differently. Channels: `main` the base colour, `spark` the squares, `trim` the hem and the cuffs.
"""

from lib.mesh import rbx

META = dict(
    id='fun-sequin-jacket', name='Sequin jacket', category='outer', tags=['jacket', 'party', 'sequin', 'fun'],
    author='room310', licence='CC0-1.0', layer=2, patterns=['plain'],
    channels={'main': dict(label='Base', default='#5a2a8a', family='cloth'),
              'spark': dict(label='Sequins', default='#f5c64a', family='cloth'),
              'trim': dict(label='Hem and cuffs', default='#1d1d24', family='cloth')},
)

INFLATE = 1.5


def build(ctx):
    main, spark, trim = ctx.channel('main'), ctx.channel('spark'), ctx.channel('trim')
    t0, t1, tw, td = ctx.t0, ctx.t1, ctx.tw, ctx.td
    torso = ctx.part('torso')
    M = ctx.M_torso
    o = 1.7
    front_gap = ((-3.0, td / 2, t0 - 5), (3.0, td / 2 + 5, t1 + 3))
    torso.box('shell', (-tw / 2 - o, -td / 2 - o, t0 - 2.0), (tw / 2 + o, td / 2 + o, t1 + 0.8), main, M=M,
              rv=3, rt=3, seg=1, cuts=[front_gap])
    torso.box('hem', (-tw / 2 - o - 0.2, -td / 2 - o - 0.2, t0 - 2.0), (tw / 2 + o + 0.2, td / 2 + o + 0.2, t0 + 1.2),
              trim, M=M, rv=3, seg=1, cuts=[((-3.2, td / 2, t0 - 5), (3.2, td / 2 + 5, t1 + 3))])
    torso.box('collar', (-tw / 2 + 5, -td / 2 - o, t1 - 1.0), (tw / 2 - 5, -td / 2 + 3.5, t1 + 3.2), main, M=M, rv=1.5, seg=1)
    # the checkerboard: four rows, two columns, every other cell filled (the base shows in the others)
    yf, yb = td / 2 + o, -td / 2 - o
    for row, x in enumerate((-9.6, 9.6, -9.6, 9.6)):
        z = t1 - 7.0 - row * 6.8
        torso.box('sf%d' % row, (x - 3.2, yf, z - 3.2), (x + 3.2, yf + 0.5, z + 3.2), spark, M=M)
        torso.box('sb%d' % row, (x - 3.2, yb - 0.5, z - 3.2), (x + 3.2, yb, z + 3.2), spark, M=M)
    for sx in (-1, 1):
        torso.box('pad%d' % sx, (sx * 13.0 - 3.4, -td / 2 - 1.0, t1 + 0.4), (sx * 13.0 + 3.4, td / 2 + 1.0, t1 + 1.7),
                  spark, M=M)
    aw = ctx.aw + 2 * INFLATE
    for sx in (-1, 1):
        arm = ctx.part('arm-l' if sx < 0 else 'arm-r')
        xo = ctx.arm_x(sx)
        Ma = ctx.M_arm(sx)
        if ctx.seated:
            fz = ctx.armZ - 76.5
            z_elbow = min(77, t1 - 6)
            rbx(arm, 'ua%d' % sx, Ma, (xo - aw / 2, -aw / 2, z_elbow - 0.5), (xo + aw / 2, aw / 2 + 2, t1 + 0.3), main, r=2, rt=3)
            arm.box('fa%d' % sx, (xo - aw / 2, -aw / 2 + 1, 76.5 + fz - INFLATE), (xo + aw / 2, 26.0, 76.5 + fz + ctx.aw + INFLATE),
                    main, M=Ma, rv=1.2, seg=1)
            arm.box('cuff%d' % sx, (xo - aw / 2 - 0.2, 24.4, 76.5 + fz - INFLATE - 0.2),
                    (xo + aw / 2 + 0.2, 26.6, 76.5 + fz + ctx.aw + INFLATE + 0.2), trim, M=Ma)
            arm.box('sp%d' % sx, (xo - 2.4, -aw / 2 + 2.0, t1 - 1.6), (xo + 2.4, aw / 2 + 2.0, t1 + 0.9), spark, M=Ma)
        else:
            zlo, zhi = t1 - ctx.th * 0.85, t1 + 0.3
            rbx(arm, 'ua%d' % sx, Ma, (xo - aw / 2, -aw / 2, zlo + 1.6), (xo + aw / 2, aw / 2, zhi), main, r=2, rt=3)
            arm.box('cuff%d' % sx, (xo - aw / 2 - 0.2, -aw / 2 - 0.2, zlo), (xo + aw / 2 + 0.2, aw / 2 + 0.2, zlo + 1.8), trim, M=Ma,
                    rv=1.0, seg=1)
            arm.box('sp%d' % sx, (xo - aw / 2 - 0.2, -aw / 2 - 0.2, zlo + 8.0), (xo + aw / 2 + 0.2, aw / 2 + 0.2, zlo + 12.0), spark, M=Ma)
