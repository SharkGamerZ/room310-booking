"""Black crew-neck sweater: a plain body with a ribbed waist and a small chest logo, long sleeves.

Wrapped from `torso_vladimiro` and the long-sleeve arms of `person()` (Vladimiro's look), body unchanged.
The torso is one rounded block in `main`, with the same cloth rib at the waist, a thin crew collar and the
small light chest logo (`logo`, the legacy `c-tee` box). The sleeves are the same rounded boxes as the legacy
arms, seated with the forearms on the desk and standing hanging; `skin` is the hands. In the mug pose the
right forearm is the legacy box arm bent 35 degrees forward with the cup in its hand.

The mug is part of the `arm-r@mug` geometry (channel `mug`) because the assembler does not build the mug item
yet; when it does, drop the cylinder and the handle from the `mug` pose build below.
"""

import math

from mathutils import Matrix, Vector

from lib.legacy_tess import fixed_diagonal
from lib.mesh import rbx

META = dict(
    id='sweater-crew', name='Crew-neck sweater', category='top',
    tags=['sweater', 'jumper', 'knit', 'crew-neck', 'long-sleeve'],
    author='room310', licence='CC0-1.0', legacy=True, layer=1, patterns=['plain'],
    poses=['seated', 'stand', 'mug'],
    channels={
        'main': dict(label='Sweater', default='#2b2b30', family='cloth'),
        'logo': dict(label='Chest logo', default='#e6e6df', family='cloth'),
        'skin': dict(label='Skin', default='#e8b592', family='skin'),
        'mug': dict(label='Mug', default='#e2e2da', family='cloth'),
    },
)


def torso(ctx):
    main, logo = ctx.channel('main'), ctx.channel('logo')
    body = ctx.part('torso')
    M = ctx.M_torso
    lo = (-ctx.tw / 2, -ctx.td / 2, ctx.t0)
    hi = (ctx.tw / 2, ctx.td / 2, ctx.t1)
    rbx(body, 't', M, lo, hi, main, r=3, rt=3)
    # ribbed waist band
    body.box('rib', (lo[0] - 0.3, lo[1] - 0.3, lo[2]), (hi[0] + 0.3, hi[1] + 0.3, lo[2] + 3),
             main, M=M, rv=3, seg=1)
    # crew collar
    body.box('coll', (lo[0] + 7, lo[1] + 3, hi[2] - 1.5), (hi[0] - 7, hi[1] + 0.4, hi[2] + 1.5),
             main, M=M)
    # the small light chest logo
    zc = lo[2] + (hi[2] - lo[2]) * 0.66
    body.box('logo', (hi[0] * 0.25, hi[1], zc - 2.5), (hi[0] * 0.25 + 4.5, hi[1] + 0.5, zc + 2.5),
             logo, M=M)


def arm_seated(ctx, sx, main, skin):
    arm = ctx.part('arm-l' if sx < 0 else 'arm-r')
    xo = ctx.arm_x(sx)
    aw, t1 = ctx.aw, ctx.t1
    M = ctx.M_arm(sx)
    xh = sx * 10.5
    z_elbow = min(77, t1 - 6)
    rbx(arm, 'ua%d' % sx, M, (xo - aw / 2, -aw / 2, z_elbow), (xo + aw / 2, aw / 2 + 2, t1 - 0.5), main,
        r=2, rt=3)
    rbx(arm, 'fa%d' % sx, M, (xo - aw / 2, 0.0, 76.5), (xo + aw / 2, 18, 76.5 + aw), main, r=1.5, seg=1)
    rbx(arm, 'fa2%d' % sx, M, (min(xo, xh * 1.25) - aw / 2 + 1, 16, 77),
        (max(xo, xh * 1.25) + aw / 2 - 1, 27, 77 + aw - 1), main, r=1.5, seg=1)
    rbx(arm, 'hand%d' % sx, M, (xh - 3.2, 26, 77.3), (xh + 3.2, 33, 81), skin, r=1.2, seg=1)


def arm_standing(ctx, sx, main, skin):
    arm = ctx.part('arm-l' if sx < 0 else 'arm-r')
    xo = ctx.arm_x(sx)
    aw, t1, th, s = ctx.aw, ctx.t1, ctx.th, ctx.s
    M = ctx.M_arm(sx)
    zlo, zhi = t1 - th * 0.85, t1 - 0.5
    rbx(arm, 'ua%d' % sx, M, (xo - aw / 2, -aw / 2, zlo), (xo + aw / 2, aw / 2, zhi), main, r=2, rt=3)
    rbx(arm, 'hand%d' % sx, M, (xo - 3, -3, zlo - 6.5 * s), (xo + 3, 3, zlo + 0.5), skin, r=1.5, seg=1)


def arm_mug(ctx, main, skin, mug):
    """The right arm: upper arm down, forearm bent forward and out, the mug by the hip."""
    sx = 1
    arm = ctx.part('arm-r')
    xo = ctx.arm_x(sx)
    aw, t1, th = ctx.aw, ctx.t1, ctx.th
    M = ctx.M_arm(sx)
    L = th * 0.86
    ez = ctx.shoulder_z - L * 0.5
    rbx(arm, 'ua%d' % sx, M, (xo - aw / 2, -aw / 2, ez - aw / 2),
        (xo + aw / 2, aw / 2, t1 - 0.5), main, r=2, rt=3)
    M_elbow = (ctx.M @ Matrix.Translation((xo, 0, ez - ctx.shoulder_z))
               @ Matrix.Rotation(math.radians(-35), 4, 'Z'))
    rbx(arm, 'fa%d' % sx, M_elbow, (-aw / 2 + 0.4, 0, -aw / 2 + 0.4), (aw / 2 - 0.4, 15, aw / 2 - 0.4),
        main, r=1.5, seg=1)
    rbx(arm, 'hand%d' % sx, M_elbow, (-3, 13, -3), (3, 20, 3), skin, r=1.5, seg=1)
    arm.cyl('mug', Vector((0, 17.5, 0.6)), 4.2, 9.4, mug, M=M_elbow)
    arm.box('mugh', (3.5, 16.5, 2.6), (7.2, 18.5, 7.2), mug, M=M_elbow)


def build(ctx):
    main, skin = ctx.channel('main'), ctx.channel('skin')
    if ctx.pose == 'mug':
        arm_mug(ctx, main, skin, ctx.channel('mug'))
        fixed_diagonal(ctx)
        return
    torso(ctx)
    for sx in (-1, 1):
        if ctx.seated:
            arm_seated(ctx, sx, main, skin)
        else:
            arm_standing(ctx, sx, main, skin)
    fixed_diagonal(ctx)
