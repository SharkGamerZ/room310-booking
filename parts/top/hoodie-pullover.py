"""Pullover hoodie: one flush body with a kangaroo pocket, a hood roll, white drawstrings and long sleeves.

Wrapped from `torso_andrea` and the long-sleeve box arms of `person()` (Andrea's light-blue hoodie). The hem,
the pocket and the sleeves keep the colour of the body, so the print, the hood roll and the white cords are the
only details. The hood lies behind the neck: a rounded roll at the back and two soft side rolls on the
shoulders, with a darker inner fold (`dark`). Two white cords (`cord`) hang down the chest from knots at the
neck, each ending in a small darker tip. The small yellow script print across the chest is a flat decal on the
atlas cell `torso-front`, painted at runtime by `hoodie-pullover` (src/lib/characters/paint/andrea.ts).
The legacy hoodie is a whole-body garment with no tee under it, so it is a `top`. Seated the long sleeves
lie on the desk with the hands on it, standing they hang, in the mug pose the right arm is bent 35 degrees
forward with the cup in its hand (the cup is part of the `arm-r@mug` geometry, channel `mug`, until the
assembler builds the mug item). Channels: `main` is the hoodie, `dark` the hood fold and tips, `cord` the
drawstrings, `skin` the hands.
"""

import math

from mathutils import Matrix, Vector

from lib.legacy_tess import fixed_diagonal
from lib.mesh import rbx

META = dict(
    id='hoodie-pullover', name='Pullover hoodie', category='top',
    tags=['hoodie', 'pullover', 'casual', 'print'],
    author='room310', licence='CC0-1.0', legacy=True, layer=1, patterns=['plain'],
    poses=['seated', 'stand', 'mug'],
    channels={
        'main': dict(label='Hoodie', default='#84accd', family='cloth'),
        'dark': dict(label='Hood fold and cord tips', default='#6b90b0', family='cloth'),
        'cord': dict(label='Drawstrings', default='#e6e6de', family='cloth'),
        'skin': dict(label='Skin', default='#e8b592', family='skin'),
        'mug': dict(label='Mug', default='#cda344', family='cloth'),
    },
)

# the sub-rectangle of the `torso-front` cell the print decal samples (fractions of the cell)
PRINT_SUB = (0.10, 0.10, 0.92, 0.36)


def torso(ctx, hood, dark, cord):
    body = ctx.part('torso')
    M = ctx.M_torso
    lo = (-ctx.tw / 2, -ctx.td / 2, ctx.t0)
    hi = (ctx.tw / 2, ctx.td / 2, ctx.t1)
    tw = hi[0] - lo[0]
    th = hi[2] - lo[2]
    # light sky-blue hoodie in one flush box
    rbx(body, 't', M, lo, hi, hood, r=3.5, rt=3.5)
    body.box('rib', (lo[0] - 0.3, lo[1] - 0.3, lo[2]), (hi[0] + 0.3, hi[1] + 0.3, lo[2] + 3.2), hood, M=M,
             rv=3.5, seg=1)
    body.box('pocket', (lo[0] + 5, hi[1], lo[2] + 3.2), (hi[0] - 5, hi[1] + 0.8, lo[2] + 12), hood, M=M,
             rv=1, seg=1)
    # the small yellow script print across the chest, a painted decal
    body.decal('print', -tw * 0.40, tw * 0.40, lo[2] + th * 0.55, lo[2] + th * 0.55 + 5.0, hi[1] + 0.28,
               ctx.atlas, 'torso-front', M=M, sub=PRINT_SUB, flip_u=True)
    # the hood lies behind the neck: a rounded roll at the back and two soft side rolls on the shoulders,
    # with a darker inner fold at the top
    body.box('hood', (lo[0] + 1, lo[1] - 3.4, hi[2] - 4.5), (hi[0] - 1, lo[1] + 7.0, hi[2] + 5.4), hood, M=M,
             rv=7, rt=4.5, rb=3, seg=1)
    for sx in (-1, 1):
        x0, x1 = sorted((sx * (tw / 2 - 7.0), sx * (tw / 2 + 1.0)))
        body.box('hoodside%d' % sx, (x0, lo[1] - 1.5, hi[2] - 3.6), (x1, lo[1] + 9.0, hi[2] + 3.0), hood, M=M,
                 rv=3, rt=3, rb=2, seg=1)
    body.box('hoodin', (lo[0] + 4, lo[1] + 5.2, hi[2] + 2.4), (hi[0] - 4, lo[1] + 8.4, hi[2] + 5.2), dark,
             M=M, rv=2.2, seg=1)
    # two white drawstrings down the chest, knotted where they leave the hood, with a small darker aglet
    # at each end
    for sx in (-1, 1):
        body.box('cord%d' % sx, (sx * 3.2 - 0.45, hi[1] + 1.2, hi[2] - 12.5),
                 (sx * 3.2 + 0.45, hi[1] + 2.1, hi[2] - 1.0), cord, M=M)
        body.box('knot%d' % sx, (sx * 3.2 - 0.8, hi[1] + 0.8, hi[2] - 2.4),
                 (sx * 3.2 + 0.8, hi[1] + 2.5, hi[2] - 0.6), cord, M=M, rv=0.5, seg=1)
        body.box('tip%d' % sx, (sx * 3.2 - 0.55, hi[1] + 1.1, hi[2] - 13.4),
                 (sx * 3.2 + 0.55, hi[1] + 2.2, hi[2] - 12.4), dark, M=M)


def upper_arm(ctx, arm, hood, sx, zlo, zhi, yhi):
    xo = ctx.arm_x(sx)
    aw = ctx.aw
    rbx(arm, 'ua%d' % sx, ctx.M_arm(sx), (xo - aw / 2, -aw / 2, zlo), (xo + aw / 2, yhi, zhi), hood, r=2, rt=3)


def arm_seated(ctx, sx, hood, skin):
    arm = ctx.part('arm-l' if sx < 0 else 'arm-r')
    xo = ctx.arm_x(sx)
    aw, t1 = ctx.aw, ctx.t1
    M = ctx.M_arm(sx)
    xh = sx * 10.5
    fz = ctx.armZ - 76.5
    z_elbow = min(77, t1 - 6)
    fa_top = 76.5 + fz + aw
    fa2_top = 77 + fz + aw - 1
    hand_top = 81 + fz
    upper_arm(ctx, arm, hood, sx, z_elbow, t1 - 0.5, aw / 2 + 2)
    rbx(arm, 'fa%d' % sx, M, (xo - aw / 2, 0.0, 76.5 + fz), (xo + aw / 2, 18, fa_top), hood, r=1.5, seg=1)
    rbx(arm, 'fa2%d' % sx, M, (min(xo, xh * 1.25) - aw / 2 + 1, 16, 77 + fz),
        (max(xo, xh * 1.25) + aw / 2 - 1, 27, fa2_top), hood, r=1.5, seg=1)
    rbx(arm, 'hand%d' % sx, M, (xh - 3.2, 26, 77.3 + fz), (xh + 3.2, 33, hand_top), skin, r=1.2, seg=1)


def arm_standing(ctx, sx, hood, skin):
    arm = ctx.part('arm-l' if sx < 0 else 'arm-r')
    xo = ctx.arm_x(sx)
    aw, t1, th, s = ctx.aw, ctx.t1, ctx.th, ctx.s
    M = ctx.M_arm(sx)
    zlo, zhi = t1 - th * 0.85, t1 - 0.5
    upper_arm(ctx, arm, hood, sx, zlo, zhi, aw / 2)
    rbx(arm, 'hand%d' % sx, M, (xo - 3, -3, zlo - 6.5 * s), (xo + 3, 3, zlo + 0.5), skin, r=1.5, seg=1)


def arm_mug(ctx, hood, skin, mug):
    """The right arm: upper arm down, forearm bent forward and out, the mug by the hip."""
    sx = 1
    arm = ctx.part('arm-r')
    xo = ctx.arm_x(sx)
    aw, t1, th = ctx.aw, ctx.t1, ctx.th
    L = th * 0.86
    ez = ctx.shoulder_z - L * 0.5
    upper_arm(ctx, arm, hood, sx, ez - aw / 2, t1 - 0.5, aw / 2)
    M_elbow = (ctx.M @ Matrix.Translation((xo, 0, ez - ctx.shoulder_z))
               @ Matrix.Rotation(math.radians(-35), 4, 'Z'))
    rbx(arm, 'fa%d' % sx, M_elbow, (-aw / 2 + 0.4, 0, -aw / 2 + 0.4), (aw / 2 - 0.4, 15, aw / 2 - 0.4), hood,
        r=1.5, seg=1)
    rbx(arm, 'hand%d' % sx, M_elbow, (-3, 13, -3), (3, 20, 3), skin, r=1.5, seg=1)
    arm.cyl('mug', Vector((0, 17.5, 0.6)), 4.2, 9.4, mug, M=M_elbow)
    arm.box('mugh', (3.5, 16.5, 2.6), (7.2, 18.5, 7.2), mug, M=M_elbow)


def build(ctx):
    hood, skin = ctx.channel('main'), ctx.channel('skin')
    if ctx.pose == 'mug':
        arm_mug(ctx, hood, skin, ctx.channel('mug'))
        fixed_diagonal(ctx)
        return
    torso(ctx, hood, ctx.channel('dark'), ctx.channel('cord'))
    for sx in (-1, 1):
        if ctx.seated:
            arm_seated(ctx, sx, hood, skin)
        else:
            arm_standing(ctx, sx, hood, skin)
    fixed_diagonal(ctx)
