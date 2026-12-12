"""Three bright bangles stacked on the right wrist, one colour each.

Same fit as the bead bracelet (behind the hand when seated, above the hand when standing). Each bangle is 1.4 cm
wide with a 0.4 cm gap. Channels `a`, `b`, `c` are the three colours.
"""

META = dict(
    id='fun-bangles', name='Stacked bangles', category='wrist', tags=['bracelet', 'bangles', 'jewellery', 'fun'],
    author='room310', licence='CC0-1.0', layer=2, slot=['wrist-r'],
    channels={'a': dict(label='Bangle 1', default='#e8508f', family='cloth'),
              'b': dict(label='Bangle 2', default='#f2c230', family='cloth'),
              'c': dict(label='Bangle 3', default='#35b6e8', family='cloth')},
)


def build(ctx):
    sx = 1
    arm = ctx.part('arm-r')
    M = ctx.M_arm(sx)
    aw = ctx.aw
    xo = ctx.arm_x(sx)
    names = ('a', 'b', 'c')
    if ctx.seated:
        fz = ctx.armZ - 76.5
        top = 77 + fz + aw - 1 + 0.25
        xh = sx * 10.5
        x0, x1 = min(xo, xh * 1.25) - aw / 2 + 0.4, max(xo, xh * 1.25) + aw / 2 - 0.4
        for k, n in enumerate(names):
            y0 = 17.4 + k * 1.9
            arm.box('bangle%d' % k, (x0, y0, 77.2 + fz), (x1, y0 + 1.4, top), ctx.channel(n), M=M)
    else:
        zlo = ctx.t1 - ctx.th * 0.85
        for k, n in enumerate(names):
            z0 = zlo + 1.1 + k * 1.9
            arm.box('bangle%d' % k, (xo - aw / 2 - 0.35, -aw / 2 - 0.35, z0), (xo + aw / 2 + 0.35, aw / 2 + 0.35, z0 + 1.4),
                    ctx.channel(n), M=M)
