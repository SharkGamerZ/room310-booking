"""Wrist watch for the left wrist: a band round the wrist and a small face, seated and standing.

Seated, the forearm lies on the desk and the band sits behind the hand (the numbers follow the
legacy watch of Taha's glb); standing, it sits just above the hand on the hanging arm. The band
is the same height in both poses. Channel `band` is the strap, `face` the dial.
"""

from lib.mesh import rbx

META = dict(
    id='watch', name='Wrist watch', category='wrist', tags=['watch', 'accessory'],
    author='room310', licence='CC0-1.0', layer=2, slot=['wrist-l'],
    channels={'band': dict(label='Strap', default='#1d1e21', family='cloth'),
              'face': dict(label='Dial', default='#cfd2d6', family='frame')},
)


def build(ctx):
    sx = -1
    arm = ctx.part('arm-l')
    M = ctx.M_arm(sx)
    aw = ctx.aw
    xo = ctx.arm_x(sx)
    band, face = ctx.channel('band'), ctx.channel('face')
    if ctx.seated:
        fz = ctx.armZ - 76.5
        top = 77 + fz + aw - 1 + 0.25
        xh = sx * 10.5
        x0, x1 = min(xo, xh * 1.25) - aw / 2 + 0.4, max(xo, xh * 1.25) + aw / 2 - 0.4
        rbx(arm, 'band', M, (x0, 23.0, 77.2 + fz), (x1, 25.4, top), band, r=0.8, seg=1)
        cx = (x0 + x1) / 2
        arm.box('face', (cx - 2.2, 22.9, top - 0.1), (cx + 2.2, 25.5, top + 0.7), face, M=M, rv=0.5, seg=1)
    else:
        zlo = ctx.t1 - ctx.th * 0.85
        rbx(arm, 'band', M, (xo - aw / 2 - 0.35, -aw / 2 - 0.35, zlo + 1.5),
            (xo + aw / 2 + 0.35, aw / 2 + 0.35, zlo + 3.8), band, r=0.6, seg=1)
        # the dial faces outwards, away from the body
        out = xo - aw / 2 - 0.35
        arm.box('face', (out - 0.7, -2.1, zlo + 1.7), (out + 0.1, 2.1, zlo + 3.6), face, M=M, rv=0.4, seg=1)
