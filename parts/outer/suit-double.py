"""Double-breasted suit jacket: the suit jacket with a wide wrapped front, peak lapels and six buttons.

Same shell, sleeves and collar as `suit-jacket` (1.7 cm outside the shirt torso, sleeves 1.5 cm outside the
shirt arms, no hands). The front panel wraps over to the wearer's left: the V closes lower, the overlap edge
is one dark step, the buttons sit in two columns. Option `pin` adds a small round lapel pin on the wearer's
left lapel: channel `pin` is its enamel, the rim is fixed off-white. Channel `main` is the cloth, `lapel`
the lapels, collar and buttons.
"""

from lib.mesh import rbx

META = dict(
    id='suit-double', name='Double-breasted suit jacket', category='outer',
    tags=['jacket', 'suit', 'formal', 'buttoned', 'double-breasted'],
    author='room310', licence='CC0-1.0', source='ai-assisted', layer=2, patterns=['plain'],
    channels={
        'main': dict(label='Cloth', default='#22304f', family='cloth'),
        'lapel': dict(label='Lapels and collar', default='#33456b', family='cloth'),
        'pin': dict(label='Lapel pin', default='#2d5fa8', family='cloth'),
    },
    options={'pin': ['none', 'round']},
)

INFLATE = 1.5


def build(ctx, pin='none'):
    main, lapel = ctx.channel('main'), ctx.channel('lapel')
    tone = ctx.channel('main', 'd1')
    t0, t1, tw, td = ctx.t0, ctx.t1, ctx.tw, ctx.td
    torso = ctx.part('torso')
    M = ctx.M_torso
    o = 1.7
    body_top = t1 + 0.6
    button = t1 - 19.0  # where the V closes, lower than the single-breasted jacket
    yf = td / 2 + o
    torso.box('shell', (-tw / 2 - o, -td / 2 - o, t0 - 1.8), (tw / 2 + o, td / 2 + o, body_top), main,
              M=M, rv=3.3, rt=3.3, seg=1,
              cuts=[((-5.2, td / 2, t0 - 2.2), (5.2, td / 2 + 6, body_top + 1))])
    # the wrapped front: a wide panel below the V, its edge one dark step on the wearer's left
    torso.box('placket', (-5.5, td / 2 + o - 0.25, t0 - 2.2), (5.5, yf + 0.25, button + 0.3), main,
              M=M, rv=0.6, seg=1)
    torso.box('wrap-edge', (4.6, yf + 0.2, t0 - 2.0), (5.4, yf + 0.45, button + 0.2), tone, M=M)
    # peak lapels: wider than the notched ones, the point turned up at the shoulder
    for sx in (-1, 1):
        top_inner, low_inner = sx * 5.2, sx * 4.8
        lpts = [(top_inner, body_top + 0.05), (sx * 9.6, body_top + 0.05), (sx * 12.2, t1 - 3.5),
                (sx * 7.2, button + 1.0), (low_inner, button - 0.1), (sx * 0.4, button + 0.4)]
        torso.prism('lapel%d' % sx, lpts, yf + 0.3, yf + 0.55, lapel, M=M)
    # six buttons in two columns below the V
    k = 0
    for z in (button - 2.5, button - 8.0, button - 13.5):
        for x in (-3.9, 3.9):
            torso.box('button%d' % k, (x - 0.6, yf + 0.2, z - 0.6), (x + 0.6, yf + 0.75, z + 0.6), lapel, M=M,
                      rv=0.3, seg=1)
            k += 1
    if pin == 'round':
        cx, cz = 8.0, t1 - 6.5
        torso.box('pin-rim', (cx - 1.3, yf + 0.45, cz - 1.3), (cx + 1.3, yf + 0.85, cz + 1.3),
                  ctx.fx('pin-rim', '#f1efe8'), M=M, rv=0.6, seg=1)
        torso.box('pin-face', (cx - 0.8, yf + 0.7, cz - 0.8), (cx + 0.8, yf + 1.05, cz + 0.8),
                  ctx.channel('pin'), M=M, rv=0.4, seg=1)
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
