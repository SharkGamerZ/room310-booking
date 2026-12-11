"""Dress shirt: a white torso shell, a pointed collar, long sleeves and bare hands.

The shirt is the `top` of the suit. It is a shell 0.7 cm outside the torso block (inside the
0.4 to 1.0 cm top band), with long sleeves on the reference arms, so the jacket (1.7 cm outside
the torso, 1.5 cm outside the arms) never z-fights it. The collar is a band round the neck plus two
pointed flaps on the chest that show inside the jacket's V. The white sleeves end half a centimetre
below the jacket cuffs, so a thin shirt cuff peeks out. Channel `main` is the cloth, `skin` the hands.
"""

from lib.mesh import rbx

META = dict(
    id='shirt-dress', name='Dress shirt', category='top', tags=['shirt', 'dress', 'collar', 'long-sleeve'],
    author='room310', licence='CC0-1.0', layer=1, patterns=['plain'],
    channels={
        'main': dict(label='Cloth', default='#f1eee6', family='cloth'),
        'skin': dict(label='Skin', default='#e8b592', family='skin'),
    },
)


def build(ctx):
    main, skin = ctx.channel('main'), ctx.channel('skin')
    torso = ctx.part('torso')
    M = ctx.M_torso
    tw, td, t0, t1 = ctx.tw, ctx.td, ctx.t0, ctx.t1
    o = 0.7
    torso.box('body', (-tw / 2 - o, -td / 2 - o, t0), (tw / 2 + o, td / 2 + o, t1), main, M=M,
              rv=3.2, rt=3.2, seg=1)
    # the collar band under the jaw
    torso.box('band', (-tw / 2 + 7, -td / 2 - 0.1, t1 - 0.8), (tw / 2 - 7, td / 2 - 0.6, t1 + 2.2),
              main, M=M, rv=1.3, seg=1)
    # two pointed collar flaps on the chest, behind the jacket V
    y0, y1 = td / 2 + 0.35, td / 2 + 1.0
    for sx in (-1, 1):
        pts = [(sx * 1.4, t1 + 1.6), (sx * 5.2, t1 + 1.2), (sx * 5.8, t1 - 2.0), (sx * 1.9, t1 - 7.0)]
        torso.prism('collar%d' % sx, pts, y0, y1, main, M=M)

    aw, th, s, armz = ctx.aw, ctx.th, ctx.s, ctx.armZ
    for sx in (-1, 1):
        arm = ctx.part('arm-l' if sx < 0 else 'arm-r')
        xo = ctx.arm_x(sx)
        Ma = ctx.M_arm(sx)
        if ctx.seated:
            fz = armz - 76.5
            xh = sx * 10.5
            z_elbow = min(77, t1 - 6)
            rbx(arm, 'ua%d' % sx, Ma, (xo - aw / 2, -aw / 2, z_elbow), (xo + aw / 2, aw / 2 + 2, t1 - 0.5),
                main, r=2, rt=3)
            rbx(arm, 'fa%d' % sx, Ma, (xo - aw / 2, 0.0, 76.5 + fz), (xo + aw / 2, 18, 76.5 + fz + aw),
                main, r=1.5, seg=1)
            rbx(arm, 'fa2%d' % sx, Ma, (min(xo, xh * 1.25) - aw / 2 + 1, 16, 77 + fz),
                (max(xo, xh * 1.25) + aw / 2 - 1, 27.2, 77 + fz + aw - 1), main, r=1.5, seg=1)
            rbx(arm, 'hand%d' % sx, Ma, (xh - 3.6, 25.5, 77.0 + fz),
                (xh + 3.6, 35.0, max(81.0 + fz, 82.0 + fz)), skin, r=1.2, seg=1)
        else:
            zlo, zhi = t1 - th * 0.85, t1 - 0.5
            # half a centimetre lower than the jacket cuff, so the white cuff shows
            rbx(arm, 'ua%d' % sx, Ma, (xo - aw / 2, -aw / 2, zlo - 0.5), (xo + aw / 2, aw / 2, zhi),
                main, r=2, rt=3)
            rbx(arm, 'hand%d' % sx, Ma, (xo - 3, -3, zlo - 7.0 * s), (xo + 3, 3, zlo + 0.5), skin,
                r=1.5, seg=1)
