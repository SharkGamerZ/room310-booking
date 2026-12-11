"""A bead bracelet for the right wrist: a thin band with a lighter bead in the middle.

Same fit as the watch (behind the hand when seated, above the hand when standing), on `arm-r`.
Channel `band` is the strap, `bead` the bead.
"""

from lib.mesh import rbx

META = dict(
    id='bracelet-bead', name='Bead bracelet', category='wrist', tags=['bracelet', 'accessory', 'jewellery'],
    author='room310', licence='CC0-1.0', layer=2, slot=['wrist-r'],
    channels={'band': dict(label='Band', default='#6b4b34', family='cloth'),
              'bead': dict(label='Bead', default='#e6c65a', family='frame')},
)


def build(ctx):
    sx = 1
    arm = ctx.part('arm-r')
    M = ctx.M_arm(sx)
    aw = ctx.aw
    xo = ctx.arm_x(sx)
    band, bead = ctx.channel('band'), ctx.channel('bead')
    if ctx.seated:
        fz = ctx.armZ - 76.5
        top = 77 + fz + aw - 1 + 0.25
        xh = sx * 10.5
        x0, x1 = min(xo, xh * 1.25) - aw / 2 + 0.4, max(xo, xh * 1.25) + aw / 2 - 0.4
        rbx(arm, 'band', M, (x0, 23.4, 77.2 + fz), (x1, 24.8, top), band, r=0.6, seg=1)
        cx = (x0 + x1) / 2
        arm.box('bead', (cx - 1.0, 23.1, top - 0.1), (cx + 1.0, 25.1, top + 0.7), bead, M=M, rv=0.4, seg=1)
    else:
        zlo = ctx.t1 - ctx.th * 0.85
        rbx(arm, 'band', M, (xo - aw / 2 - 0.3, -aw / 2 - 0.3, zlo + 1.9),
            (xo + aw / 2 + 0.3, aw / 2 + 0.3, zlo + 3.3), band, r=0.5, seg=1)
        out = xo + aw / 2 + 0.3
        arm.box('bead', (out - 0.1, -1.0, zlo + 1.9), (out + 0.7, 1.0, zlo + 3.3), bead, M=M, rv=0.4, seg=1)
