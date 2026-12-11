"""Open black blazer: two side panels, two lapels, a back panel and a button, with long sleeves.

Wrapped from `torso_elia` (the jacket part of it) and the long-sleeve arms of `person()` (Elia's look). The
shirt box and the two burgundy collar wings of the same legacy builder live in `top/shirt-button`, which the
blazer is worn over. The sleeves are the black blazer cloth and `skin` is the hands. In the mug pose the
right forearm is the legacy box arm bent 35 degrees forward with the cup in its hand; the mug is part of the
`arm-r@mug` geometry (channel `mug`) because the assembler does not add the mug item yet.
"""

import math

from mathutils import Matrix, Vector

from lib.legacy_tess import fixed_diagonal
from lib.mesh import rbx

META = dict(
    id='blazer', name='Open blazer', category='outer',
    tags=['blazer', 'jacket', 'open', 'long-sleeve'],
    author='room310', licence='CC0-1.0', legacy=True, layer=2, patterns=['plain'],
    poses=['seated', 'stand', 'mug'],
    channels={
        'main': dict(label='Blazer', default='#28282d', family='cloth'),
        'button': dict(label='Button', default='#363e43', family='cloth'),
        'skin': dict(label='Skin', default='#e8b592', family='skin'),
        'mug': dict(label='Mug', default='#b4463d', family='cloth'),
    },
)


def torso(ctx):
    main, button = ctx.channel('main'), ctx.channel('button')
    body = ctx.part('torso')
    M = ctx.M_torso
    lo = (-ctx.tw / 2, -ctx.td / 2, ctx.t0)
    hi = (ctx.tw / 2, ctx.td / 2, ctx.t1)
    for sx in (-1, 1):
        a, b = (lo[0], -5.0) if sx < 0 else (5.0, hi[0])
        rbx(body, 'bl%d' % sx, M, (a, lo[1], lo[2] - 2), (b, hi[1] + 0.6, hi[2]), main, r=2.5, rt=2.5)
        body.box('lap%d' % sx, (sx * 5.0 - 2, hi[1] + 0.5, hi[2] - 13), (sx * 5.0 + 2, hi[1] + 1.2, hi[2]),
                 main, M=M)
    rbx(body, 'blb', M, (lo[0], lo[1], lo[2] - 2), (hi[0], hi[1] - 2, hi[2]), main, r=2.5, rt=2.5)
    body.box('button', (5.6, hi[1] + 0.6, lo[2] + 7), (7.2, hi[1] + 1.1, lo[2] + 8.6), button, M=M)


def arm_seated(ctx, sx, cloth, skin):
    arm = ctx.part('arm-l' if sx < 0 else 'arm-r')
    xo = ctx.arm_x(sx)
    aw, t1 = ctx.aw, ctx.t1
    M = ctx.M_arm(sx)
    xh = sx * 10.5
    z_elbow = min(77, t1 - 6)
    rbx(arm, 'ua%d' % sx, M, (xo - aw / 2, -aw / 2, z_elbow), (xo + aw / 2, aw / 2 + 2, t1 - 0.5), cloth,
        r=2, rt=3)
    rbx(arm, 'fa%d' % sx, M, (xo - aw / 2, 0.0, 76.5), (xo + aw / 2, 18, 76.5 + aw), cloth, r=1.5, seg=1)
    rbx(arm, 'fa2%d' % sx, M, (min(xo, xh * 1.25) - aw / 2 + 1, 16, 77),
        (max(xo, xh * 1.25) + aw / 2 - 1, 27, 77 + aw - 1), cloth, r=1.5, seg=1)
    rbx(arm, 'hand%d' % sx, M, (xh - 3.2, 26, 77.3), (xh + 3.2, 33, 81), skin, r=1.2, seg=1)


def arm_standing(ctx, sx, cloth, skin):
    arm = ctx.part('arm-l' if sx < 0 else 'arm-r')
    xo = ctx.arm_x(sx)
    aw, t1, th, s = ctx.aw, ctx.t1, ctx.th, ctx.s
    M = ctx.M_arm(sx)
    zlo, zhi = t1 - th * 0.85, t1 - 0.5
    rbx(arm, 'ua%d' % sx, M, (xo - aw / 2, -aw / 2, zlo), (xo + aw / 2, aw / 2, zhi), cloth, r=2, rt=3)
    rbx(arm, 'hand%d' % sx, M, (xo - 3, -3, zlo - 6.5 * s), (xo + 3, 3, zlo + 0.5), skin, r=1.5, seg=1)


def arm_mug(ctx, cloth, skin, mug):
    """The right arm: upper arm down, forearm bent forward and out, the mug by the hip."""
    sx = 1
    arm = ctx.part('arm-r')
    xo = ctx.arm_x(sx)
    aw, t1, th = ctx.aw, ctx.t1, ctx.th
    M = ctx.M_arm(sx)
    L = th * 0.86
    ez = ctx.shoulder_z - L * 0.5
    rbx(arm, 'ua%d' % sx, M, (xo - aw / 2, -aw / 2, ez - aw / 2),
        (xo + aw / 2, aw / 2, t1 - 0.5), cloth, r=2, rt=3)
    M_elbow = (ctx.M @ Matrix.Translation((xo, 0, ez - ctx.shoulder_z))
               @ Matrix.Rotation(math.radians(-35), 4, 'Z'))
    rbx(arm, 'fa%d' % sx, M_elbow, (-aw / 2 + 0.4, 0, -aw / 2 + 0.4), (aw / 2 - 0.4, 15, aw / 2 - 0.4),
        cloth, r=1.5, seg=1)
    rbx(arm, 'hand%d' % sx, M_elbow, (-3, 13, -3), (3, 20, 3), skin, r=1.5, seg=1)
    arm.cyl('mug', Vector((0, 17.5, 0.6)), 4.2, 9.4, mug, M=M_elbow)
    arm.box('mugh', (3.5, 16.5, 2.6), (7.2, 18.5, 7.2), mug, M=M_elbow)


def build(ctx):
    cloth, skin = ctx.channel('main'), ctx.channel('skin')
    if ctx.pose == 'mug':
        arm_mug(ctx, cloth, skin, ctx.channel('mug'))
        fixed_diagonal(ctx)
        return
    torso(ctx)
    for sx in (-1, 1):
        if ctx.seated:
            arm_seated(ctx, sx, cloth, skin)
        else:
            arm_standing(ctx, sx, cloth, skin)
    fixed_diagonal(ctx)
