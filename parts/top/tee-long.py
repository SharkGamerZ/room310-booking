"""Plain long-sleeve top: one rounded body block, a low neck band and two long sleeves with bare hands.

Wrapped from the guest's `T_plain('g-cloth')` torso and the long-sleeve arms of `person()`. The guest is a
placeholder: no print, no hem band, only the flat cloth and the skin of the hands. Channel `main` is the
cloth, `skin` the hands.
"""

from lib.legacy_tess import fixed_diagonal
from lib.mesh import rbx

META = dict(
    id='tee-long', name='Long-sleeve top', category='top', tags=['tee', 'long-sleeve', 'plain'],
    author='room310', licence='CC0-1.0', legacy=True, layer=1, patterns=['plain'],
    channels={
        'main': dict(label='Cloth', default='#93a6b6', family='cloth'),
        'skin': dict(label='Skin', default='#e8b592', family='skin'),
    },
)


def torso(ctx):
    main = ctx.channel('main')
    body = ctx.part('torso')
    M = ctx.M_torso
    lo = (-ctx.tw / 2, -ctx.td / 2, ctx.t0)
    hi = (ctx.tw / 2, ctx.td / 2, ctx.t1)
    rbx(body, 'tee', M, lo, hi, main, r=3, rt=3)
    body.box('coll', (lo[0] + 7, lo[1] + 3, hi[2] - 1.5), (hi[0] - 7, hi[1] + 0.4, hi[2] + 1.5),
             main, M=M)


def arm_seated(ctx, sx, sleeve, skin):
    arm = ctx.part('arm-l' if sx < 0 else 'arm-r')
    xo = ctx.arm_x(sx)
    aw, t1 = ctx.aw, ctx.t1
    M = ctx.M_arm(sx)
    xh = sx * 10.5
    z_elbow = min(77, t1 - 6)
    rbx(arm, 'ua%d' % sx, M, (xo - aw / 2, -aw / 2, z_elbow), (xo + aw / 2, aw / 2 + 2, t1 - 0.5), sleeve,
        r=2, rt=3)
    rbx(arm, 'fa%d' % sx, M, (xo - aw / 2, 0.0, 76.5), (xo + aw / 2, 18, 76.5 + aw), sleeve, r=1.5, seg=1)
    rbx(arm, 'fa2%d' % sx, M, (min(xo, xh * 1.25) - aw / 2 + 1, 16, 77),
        (max(xo, xh * 1.25) + aw / 2 - 1, 27, 77 + aw - 1), sleeve, r=1.5, seg=1)
    rbx(arm, 'hand%d' % sx, M, (xh - 3.2, 26, 77.3), (xh + 3.2, 33, 81), skin, r=1.2, seg=1)


def arm_standing(ctx, sx, sleeve, skin):
    arm = ctx.part('arm-l' if sx < 0 else 'arm-r')
    xo = ctx.arm_x(sx)
    aw, t1, th, s = ctx.aw, ctx.t1, ctx.th, ctx.s
    M = ctx.M_arm(sx)
    zlo, zhi = t1 - th * 0.85, t1 - 0.5
    rbx(arm, 'ua%d' % sx, M, (xo - aw / 2, -aw / 2, zlo), (xo + aw / 2, aw / 2, zhi), sleeve, r=2, rt=3)
    rbx(arm, 'hand%d' % sx, M, (xo - 3, -3, zlo - 6.5 * s), (xo + 3, 3, zlo + 0.5), skin, r=1.5, seg=1)


def build(ctx):
    sleeve, skin = ctx.channel('main'), ctx.channel('skin')
    torso(ctx)
    for sx in (-1, 1):
        if ctx.seated:
            arm_seated(ctx, sx, sleeve, skin)
        else:
            arm_standing(ctx, sx, sleeve, skin)
    fixed_diagonal(ctx)
