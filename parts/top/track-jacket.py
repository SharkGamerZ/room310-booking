"""90s track jacket: a flush painted body, split sleeves with ribbed cuffs, stand-up collar, ribbed waist, zip.

Wrapped from `torso_matteo` and the long split-sleeve arms of `person()` (Matteo's look). The torso box and the
upper arms are flush boxes that sample the `top` cells of the atlas, which the painter `track-jacket`
(src/lib/characters/paint/matteo.ts) fills: the white body over a grey-teal lower part with the chevron
between them, the raglan print of blue and black shards, the small logo and the sleeve split. Geometry on top
of it: the grey zip and its pull (fixed colour), a stand-up collar and a ribbed waist band in `accent`, ribs and
a darker collar edge in `trim`. Forearms are the `accent` cuff, `skin` is the hands. The legacy jacket is a
whole-body garment with no tee under it, so it is a `top`; it sits at tee level, not over a tee.
Seated the forearms lie on the desk with two thin cuff ribs, standing they hang with three; in the mug pose the
right arm is the legacy box arm bent 35 degrees forward with the cup in its hand.

The mug is part of the `arm-r@mug` geometry (channel `mug`) because the assembler does not build the mug
item yet; when it does, drop the cylinder and the handle from the `mug` pose build below.
"""

import math

from mathutils import Matrix, Vector

from lib.legacy_tess import fixed_diagonal
from lib.mesh import rbx

META = dict(
    id='track-jacket', name='Track jacket', category='top',
    tags=['jacket', 'track', 'sporty', 'zip'],
    author='room310', licence='CC0-1.0', legacy=True, layer=1, patterns=['plain'],
    poses=['seated', 'stand', 'mug'],
    channels={
        'main': dict(label='Body and sleeves', default='#dedfd8', family='cloth'),
        'accent': dict(label='Lower body, collar, cuffs', default='#7a9395', family='cloth'),
        'trim': dict(label='Ribs and collar edge', default='#486064', family='cloth'),
        'skin': dict(label='Skin', default='#e8b592', family='skin'),
        'mug': dict(label='Mug', default='#cda344', family='cloth'),
    },
)

SLEEVE_CELLS = dict(front='sleeve', back='sleeve', side='sleeve', top='sleeve', bottom='sleeve')


def torso(ctx, accent, trim):
    body = ctx.part('torso')
    M = ctx.M_torso
    zip_colour = ctx.fx('zip', '#a4a6a6')
    lo = (-ctx.tw / 2, -ctx.td / 2, ctx.t0)
    hi = (ctx.tw / 2, ctx.td / 2, ctx.t1)
    tw = hi[0] - lo[0]
    body.box('jacket', lo, hi, ctx.atlas, M=M, rv=3, rt=3, seg=1)
    body.uv_box(ctx.atlas, dict(front='torso-front', back='torso-back', side='side', top='shoulder',
                                bottom='side'))
    # grey zip and pull
    body.box('zip', (-0.6, hi[1], lo[2] + 1.2), (0.6, hi[1] + 0.75, hi[2] - 2.2), zip_colour, M=M)
    body.box('zipp', (-1.0, hi[1] + 0.75, hi[2] - 8.0), (1.0, hi[1] + 1.0, hi[2] - 6.4), zip_colour, M=M)
    # stand-up collar with a darker top edge
    body.box('coll', (lo[0] + 6, lo[1] + 2, hi[2] - 1), (hi[0] - 6, hi[1] + 0.6, hi[2] + 3.5), accent, M=M,
             rv=1.5, seg=1)
    body.box('colltop', (lo[0] + 6.5, hi[1] + 0.6, hi[2] + 2.8), (hi[0] - 6.5, hi[1] + 0.9, hi[2] + 3.5),
             trim, M=M)
    # ribbed waist band
    body.box('band', (lo[0] - 0.3, lo[1] - 0.3, lo[2]), (hi[0] + 0.3, hi[1] + 0.3, lo[2] + 3.5), accent, M=M,
             rv=3, seg=1)
    for k in range(2):
        x = lo[0] + 6.0 + k * (tw - 12.0)
        body.box('hemf%d' % k, (x - 0.28, hi[1] + 0.3, lo[2] + 0.4), (x + 0.28, hi[1] + 0.58, lo[2] + 3.2),
                 trim, M=M)
        body.box('hemb%d' % k, (x - 0.28, lo[1] - 0.58, lo[2] + 0.4), (x + 0.28, lo[1] - 0.3, lo[2] + 3.2),
                 trim, M=M)
    for sx in (-1, 1):
        x0, x1 = sorted((sx * (tw / 2 + 0.3), sx * (tw / 2 + 0.58)))
        body.box('hems%d' % sx, (x0, -0.28, lo[2] + 0.4), (x1, 0.28, lo[2] + 3.2), trim, M=M)


def upper_arm(ctx, arm, sx, zlo, zhi, yhi):
    """The flush split sleeve: one box that samples the sleeve cell."""
    xo = ctx.arm_x(sx)
    aw = ctx.aw
    rbx(arm, 'ua%d' % sx, ctx.M_arm(sx), (xo - aw / 2, -aw / 2, zlo), (xo + aw / 2, yhi, zhi), ctx.atlas,
        r=2, rt=3)
    arm.uv_box(ctx.atlas, SLEEVE_CELLS)


def ribs(ctx, arm, sx, zlo, yhi, trim, seated=False):
    xo = ctx.arm_x(sx)
    aw, s = ctx.aw, ctx.s
    M = ctx.M_arm(sx)
    if seated:
        # the forearm runs along +Y, so the ribs are thin Y plates
        for k, yy in enumerate((12.5, 14.5)):
            rbx(arm, 'rib%d-%d' % (sx, k), M, (xo - aw / 2 - 0.3, yy * s, 76.2),
                (xo + aw / 2 + 0.3, yy * s + 0.6, 76.5 + aw + 0.3), trim, r=0.4, seg=1)
        return
    for k in range(3):
        z = zlo + (1.0 + k * 1.1) * s
        rbx(arm, 'rib%d-%d' % (sx, k), M, (xo - aw / 2 - 0.3, -aw / 2 - 0.3, z),
            (xo + aw / 2 + 0.3, yhi + 0.3, z + 0.6 * s), trim, r=0.4, seg=1)


def arm_seated(ctx, sx, cuff, skin, trim):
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
    upper_arm(ctx, arm, sx, z_elbow, t1 - 0.5, aw / 2 + 2)
    rbx(arm, 'fa%d' % sx, M, (xo - aw / 2, 0.0, 76.5 + fz), (xo + aw / 2, 18, fa_top), cuff, r=1.5, seg=1)
    rbx(arm, 'fa2%d' % sx, M, (min(xo, xh * 1.25) - aw / 2 + 1, 16, 77 + fz),
        (max(xo, xh * 1.25) + aw / 2 - 1, 27, fa2_top), cuff, r=1.5, seg=1)
    rbx(arm, 'hand%d' % sx, M, (xh - 3.2, 26, 77.3 + fz), (xh + 3.2, 33, hand_top), skin, r=1.2, seg=1)
    ribs(ctx, arm, sx, z_elbow, aw / 2 + 2, trim, seated=True)


def arm_standing(ctx, sx, skin, trim):
    arm = ctx.part('arm-l' if sx < 0 else 'arm-r')
    xo = ctx.arm_x(sx)
    aw, t1, th, s = ctx.aw, ctx.t1, ctx.th, ctx.s
    M = ctx.M_arm(sx)
    zlo, zhi = t1 - th * 0.85, t1 - 0.5
    upper_arm(ctx, arm, sx, zlo, zhi, aw / 2)
    rbx(arm, 'hand%d' % sx, M, (xo - 3, -3, zlo - 6.5 * s), (xo + 3, 3, zlo + 0.5), skin, r=1.5, seg=1)
    ribs(ctx, arm, sx, zlo, aw / 2, trim)


def arm_mug(ctx, cuff, skin, mug, trim):
    """The right arm: upper arm down, forearm bent forward and out, the mug by the hip."""
    sx = 1
    arm = ctx.part('arm-r')
    xo = ctx.arm_x(sx)
    aw, t1, th = ctx.aw, ctx.t1, ctx.th
    L = th * 0.86
    ez = ctx.shoulder_z - L * 0.5
    upper_arm(ctx, arm, sx, ez - aw / 2, t1 - 0.5, aw / 2)
    M_elbow = (ctx.M @ Matrix.Translation((xo, 0, ez - ctx.shoulder_z))
               @ Matrix.Rotation(math.radians(-35), 4, 'Z'))
    rbx(arm, 'fa%d' % sx, M_elbow, (-aw / 2 + 0.4, 0, -aw / 2 + 0.4), (aw / 2 - 0.4, 15, aw / 2 - 0.4), cuff,
        r=1.5, seg=1)
    rbx(arm, 'hand%d' % sx, M_elbow, (-3, 13, -3), (3, 20, 3), skin, r=1.5, seg=1)
    arm.cyl('mug', Vector((0, 17.5, 0.6)), 4.2, 9.4, mug, M=M_elbow)
    arm.box('mugh', (3.5, 16.5, 2.6), (7.2, 18.5, 7.2), mug, M=M_elbow)
    ribs(ctx, arm, sx, ez - aw / 2, aw / 2, trim)


def build(ctx):
    accent, trim = ctx.channel('accent'), ctx.channel('trim')
    skin = ctx.channel('skin')
    if ctx.pose == 'mug':
        arm_mug(ctx, accent, skin, ctx.channel('mug'), trim)
        fixed_diagonal(ctx)
        return
    torso(ctx, accent, trim)
    for sx in (-1, 1):
        if ctx.seated:
            arm_seated(ctx, sx, accent, skin, trim)
        else:
            arm_standing(ctx, sx, skin, trim)
    fixed_diagonal(ctx)
