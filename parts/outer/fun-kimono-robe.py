"""Kimono robe: a hip-length wrap jacket with crossed lapels, a broad sash with a big bow, and huge sleeves.

The shell is closed (no front gap); two bands cross over the chest from the neck to the waist (left over right), an
8 cm sash sits at the waist with a flat bow and two tails behind, and the sleeves are 14.5 cm wide boxes that hang to
the wrist, with a contrasting hem, so the silhouette from the front is a wide A. The wide sleeves are on the arm nodes, the sash
and the shell stay inside the outer band of the torso (it does not reach the thighs, so it works seated). Channels: `main`
the robe, `trim` the lapels, cuffs and hem, `sash` the sash.
"""

import math

from lib.bands import rrect_band

META = dict(
    id='fun-kimono-robe', name='Kimono robe', category='outer', tags=['kimono', 'robe', 'wrap', 'fun'],
    author='room310', licence='CC0-1.0', layer=2, patterns=['plain'],
    channels={'main': dict(label='Robe', default='#2a4d8f', family='cloth'),
              'trim': dict(label='Lapels and cuffs', default='#f3efe6', family='cloth'),
              'sash': dict(label='Sash', default='#d43a5a', family='cloth')},
)


def build(ctx):
    main, trim, sash = ctx.channel('main'), ctx.channel('trim'), ctx.channel('sash')
    t0, t1, tw, td, aw = ctx.t0, ctx.t1, ctx.tw, ctx.td, ctx.aw
    torso = ctx.part('torso')
    M = ctx.M_torso
    o = 1.7
    torso.box('shell', (-tw / 2 - o, -td / 2 - o, t0 - 2.0), (tw / 2 + o, td / 2 + o, t1 + 0.8), main, M=M, rv=3, rt=3, seg=1)
    torso.box('hem', (-tw / 2 - o - 0.2, -td / 2 - o - 0.2, t0 - 2.0), (tw / 2 + o + 0.2, td / 2 + o + 0.2, t0 + 0.8), trim, M=M, rv=3, seg=1)
    y = td / 2 + o
    # the crossed lapels, left over right
    torso.prism('lapel-a', [(-6.4, t1 + 0.6), (-1.6, t1 + 0.6), (9.0, t0 + 8.0), (4.4, t0 + 8.0)], y - 0.1, y + 0.5, trim, M=M)
    torso.prism('lapel-b', [(6.4, t1 + 0.6), (1.6, t1 + 0.6), (-9.0, t0 + 8.0), (-4.4, t0 + 8.0)], y + 0.3, y + 0.9, trim, M=M)
    torso.box('collar', (-tw / 2 + 4, -td / 2 - o, t1 - 1.0), (tw / 2 - 4, -td / 2 + 3.5, t1 + 2.6), trim, M=M, rv=1.5, seg=1)
    rrect_band(torso, 'sash', M, sash, tw / 2 + 2.1, td / 2 + 2.1, 5.6, t0 + 2.6, t0 + 10.6, lip=0, n=16)
    yb = -td / 2 - 2.2
    torso.box('bow', (-6.0, yb, t0 + 2.4), (6.0, yb + 1.0, t0 + 10.8), sash, M=M, rv=1.0, seg=1)
    for sx in (-1, 1):
        torso.prism('tail%d' % sx, [(sx * 1.0, t0 + 3.0), (sx * 4.8, t0 + 3.0), (sx * 6.4, t0 - 8.0), (sx * 2.4, t0 - 8.0)], yb, yb + 0.8, sash, M=M)
    W = aw + 7.0
    for sx in (-1, 1):
        arm = ctx.part('arm-l' if sx < 0 else 'arm-r')
        xo = ctx.arm_x(sx)
        Ma = ctx.M_arm(sx)
        if ctx.seated:
            fz = ctx.armZ - 76.5
            z_elbow = min(77, t1 - 6)
            arm.box('ua%d' % sx, (xo - W / 2, -W / 2 + 1, z_elbow - 1.0), (xo + W / 2, W / 2 + 2, t1 + 0.3), main, M=Ma, rv=2.0, rt=3.0, seg=1)
            arm.box('fa%d' % sx, (xo - W / 2, -W / 2 + 2, 76.5 + fz - 3.0), (xo + W / 2, 26.0, 76.5 + fz + aw + 3.0), main, M=Ma, rv=2.0, seg=1)
            arm.box('cuff%d' % sx, (xo - W / 2 - 0.2, 23.2, 76.5 + fz - 3.2), (xo + W / 2 + 0.2, 26.4, 76.5 + fz + aw + 3.2), trim, M=Ma)
        else:
            zlo, zhi = t1 - ctx.th * 0.85, t1 + 0.3
            arm.box('ua%d' % sx, (xo - W / 2, -W / 2, zlo - 2.0), (xo + W / 2, W / 2, zhi), main, M=Ma, rv=2.0, rt=3.0, seg=1)
            arm.box('cuff%d' % sx, (xo - W / 2 - 0.2, -W / 2 - 0.2, zlo - 2.2), (xo + W / 2 + 0.2, W / 2 + 0.2, zlo + 1.0), trim, M=Ma)
