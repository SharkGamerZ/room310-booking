"""Suit jacket: a buttoned shell with a V opening, notched lapels, a collar and long sleeves.

A shell 1.7 cm outside the shirt torso and sleeves 1.5 cm outside the shirt arms, so it never
z-fights the shirt under it. The front is closed from the hem to the top button and opens in a V
above it, with lighter lapel panels along the V and two buttons below. The back collar is in the
lapel colour. It owns no hands: the shirt's hands come out of the cuffs. Channel `main` is the
cloth (buttons and cuffs one dark step), `lapel` the lapels and collar.
"""

from lib.mesh import rbx

META = dict(
    id='suit-jacket', name='Suit jacket', category='outer', tags=['jacket', 'suit', 'formal', 'buttoned'],
    author='room310', licence='CC0-1.0', layer=2, patterns=['plain'],
    channels={
        'main': dict(label='Cloth', default='#27324a', family='cloth'),
        'lapel': dict(label='Lapels and collar', default='#3a4866', family='cloth'),
    },
)

INFLATE = 1.5


def build(ctx):
    main, lapel = ctx.channel('main'), ctx.channel('lapel')
    tone = ctx.channel('main', 'd1')
    t0, t1, tw, td = ctx.t0, ctx.t1, ctx.tw, ctx.td
    torso = ctx.part('torso')
    M = ctx.M_torso
    o = 1.7
    body_top = t1 + 0.6
    button = t1 - 16.0  # the top button, where the V closes
    yf = td / 2 + o
    # the shell keeps its rounded corners; the front gap is closed by a placket below the top button
    torso.box('shell', (-tw / 2 - o, -td / 2 - o, t0 - 1.8), (tw / 2 + o, td / 2 + o, body_top), main,
              M=M, rv=3.3, rt=3.3, seg=1,
              cuts=[((-5.2, td / 2, t0 - 2.2), (5.2, td / 2 + 6, body_top + 1))])
    torso.box('placket', (-5.5, td / 2 + o - 0.25, t0 - 2.2), (5.5, yf + 0.25, button + 0.3), main,
              M=M, rv=0.6, seg=1)
    # the lapels lie on the front edges and turn the gap into a V above the button
    for sx in (-1, 1):
        top_inner, low_inner = sx * 5.2, sx * 0.6
        lpts = [(top_inner, body_top + 0.05), (sx * 10.4, body_top + 0.05),
                (sx * 5.6, button + 1.2), (low_inner, button - 0.1)]
        torso.prism('lapel%d' % sx, lpts, yf + 0.3, yf + 0.55, lapel, M=M)
    # a two-button front below the V
    for k, z in enumerate((button - 3.0, button - 10.0)):
        torso.box('button%d' % k, (2.2, yf, z - 0.6), (3.4, yf + 0.55, z + 0.6), lapel, M=M,
                  rv=0.3, seg=1)
    # the collar round the back of the neck
    torso.box('collar', (-tw / 2 + 5, -td / 2 - o, t1 - 1.2), (tw / 2 - 5, -td / 2 + 3.0, t1 + 3.0),
              lapel, M=M, rv=1.5, seg=1)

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
            arm.box('fa%d' % sx, (xo - aw / 2, -aw / 2 + 1, 76.5 + fz - INFLATE),
                    (xo + aw / 2, 26.0, 76.5 + fz + ctx.aw + INFLATE), main, M=Ma, rv=1.2, seg=1)
            arm.box('cuff%d' % sx, (xo - aw / 2 - 0.2, 24.4, 76.5 + fz - INFLATE - 0.2),
                    (xo + aw / 2 + 0.2, 26.6, 76.5 + fz + ctx.aw + INFLATE + 0.2), tone, M=Ma)
        else:
            zlo, zhi = t1 - ctx.th * 0.85, t1 + 0.3
            rbx(arm, 'ua%d' % sx, Ma, (xo - aw / 2, -aw / 2, zlo + 1.6), (xo + aw / 2, aw / 2, zhi),
                main, r=2, rt=3)
            arm.box('cuff%d' % sx, (xo - aw / 2 - 0.2, -aw / 2 - 0.2, zlo),
                    (xo + aw / 2 + 0.2, aw / 2 + 0.2, zlo + 1.8), tone, M=Ma, rv=1.0, seg=1)
