"""Checked flannel shirt: a flush painted body and long painted sleeves, a collar and a line of buttons.

Wrapped from `torso_desensi` and the long-sleeve box arms of `person()` (De Sensi's mustard and navy flannel).
The torso box and every sleeve box (upper arm, both forearm boxes seated, the pointing arm) are flush boxes that
sample the `top` cells of the atlas, which the painter `shirt-flannel` (src/lib/characters/paint/desensi.ts)
fills with the big buffalo check: an ochre ground, navy bands crossing it (darkest at the crossings) and a thin
lighter line through the open squares. One period is twelve texels, about three art pixels at room size, so the
check reads in the room view. Geometry on top of it: a collar in the ground colour and four white buttons down
the front (fixed colour `button`). The hands are `skin`. The legacy shirt is a whole-body garment with no tee
under it, so it is a `top`. Seated the sleeves lie on the desk with the hands on it, standing they hang, and in
the pointing pose the right arm swings up and forward (130 degrees about the shoulder, a touch outward) to
point at the whiteboard: a hand and one extended finger at its end (`arm-r@point`). Option `fit`: `scaled` (the
reference shirt, scaled by the assembler) or `desensi` (built on his 1.98 m body, whose torso and arm numbers are
not a scaled copy of the reference). There is no mug pose: the
legacy De Sensi never had one.
Channels: `main` the ground and the collar, `light` the thin line through the open squares, `check` the navy
bands, `crossing` the darker navy where they cross (the last three are painted at runtime), `skin` the hands.
"""

import math

from mathutils import Matrix

from lib.fit import rebody
from lib.legacy_tess import fixed_diagonal
from lib.mesh import rbx

META = dict(
    id='shirt-flannel', name='Flannel shirt', category='top',
    tags=['shirt', 'flannel', 'plaid', 'check', 'buttons'],
    author='room310', licence='CC0-1.0', legacy=True, layer=1, patterns=['plain'],
    poses=['seated', 'stand', 'point'],
    options={'fit': ['scaled', 'desensi']},
    channels={
        'main': dict(label='Ground and collar', default='#b07a2e', family='cloth'),
        'light': dict(label='Light check line', default='#d2a45c', family='cloth'),
        'check': dict(label='Check bands', default='#2c3a55', family='cloth'),
        'crossing': dict(label='Band crossings', default='#1e2a40', family='cloth'),
        'skin': dict(label='Skin', default='#e8b592', family='skin'),
    },
)

# the body the `desensi` variant is baked for (1.98 m: absolute legacy offsets do not scale)
DESENSI = dict(height=1.98, build='average', legs='average', head='standard')

SLEEVE_CELLS = dict(front='sleeve', back='sleeve', side='sleeve', top='sleeve', bottom='sleeve')


def torso(ctx, collar):
    body = ctx.part('torso')
    M = ctx.M_torso
    button = ctx.fx('button', '#e2e2da')
    lo = (-ctx.tw / 2, -ctx.td / 2, ctx.t0)
    hi = (ctx.tw / 2, ctx.td / 2, ctx.t1)
    body.box('shirt', lo, hi, ctx.atlas, M=M, rv=3, rt=3, seg=1)
    body.uv_box(ctx.atlas, dict(front='torso-front', back='torso-back', side='side', top='shoulder',
                                bottom='side'))
    body.box('coll', (lo[0] + 5, hi[1] - 3, hi[2] - 4), (hi[0] - 5, hi[1] + 0.8, hi[2] + 1.5), collar, M=M)
    for k in range(4):
        body.box('btn%d' % k, (-0.8, hi[1] + 0.3, lo[2] + 5 + k * 10), (0.8, hi[1] + 0.9, lo[2] + 6.6 + k * 10),
                 button, M=M)


def sleeve_box(ctx, arm, name, M, lo, hi, **kw):
    """One flush sleeve box that samples the sleeve cell over its own bounds."""
    rbx(arm, name, M, lo, hi, ctx.atlas, **kw)
    arm.uv_box(ctx.atlas, SLEEVE_CELLS, bounds=arm.last_bounds, faces=arm.last_faces)


def arm_seated(ctx, sx, skin):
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
    sleeve_box(ctx, arm, 'ua%d' % sx, M, (xo - aw / 2, -aw / 2, z_elbow), (xo + aw / 2, aw / 2 + 2, t1 - 0.5),
               r=2, rt=3)
    sleeve_box(ctx, arm, 'fa%d' % sx, M, (xo - aw / 2, 0.0, 76.5 + fz), (xo + aw / 2, 18, fa_top), r=1.5, seg=1)
    sleeve_box(ctx, arm, 'fa2%d' % sx, M, (min(xo, xh * 1.25) - aw / 2 + 1, 16, 77 + fz),
               (max(xo, xh * 1.25) + aw / 2 - 1, 27, fa2_top), r=1.5, seg=1)
    rbx(arm, 'hand%d' % sx, M, (xh - 3.2, 26, 77.3 + fz), (xh + 3.2, 33, hand_top), skin, r=1.2, seg=1)


def arm_standing(ctx, sx, skin):
    arm = ctx.part('arm-l' if sx < 0 else 'arm-r')
    xo = ctx.arm_x(sx)
    aw, t1, th, s = ctx.aw, ctx.t1, ctx.th, ctx.s
    M = ctx.M_arm(sx)
    zlo, zhi = t1 - th * 0.85, t1 - 0.5
    sleeve_box(ctx, arm, 'ua%d' % sx, M, (xo - aw / 2, -aw / 2, zlo), (xo + aw / 2, aw / 2, zhi), r=2, rt=3)
    rbx(arm, 'hand%d' % sx, M, (xo - 3, -3, zlo - 6.5 * s), (xo + 3, 3, zlo + 0.5), skin, r=1.5, seg=1)


def arm_point(ctx, skin):
    """The right arm swung up and forward (and a touch outward) from the shoulder: -Z of the arm frame
    points at the whiteboard."""
    arm = ctx.part('arm-r')
    aw, th = ctx.aw, ctx.th
    L = th * 1.2
    M_point = ctx.M @ Matrix.Rotation(math.radians(-130), 4, 'Y') @ Matrix.Rotation(math.radians(-24), 4, 'X')
    sleeve_box(ctx, arm, 'ua1', M_point, (-aw / 2, -aw / 2, -L * 0.62), (aw / 2, aw / 2, 0.5), r=2, rt=3)
    sleeve_box(ctx, arm, 'fa1', M_point, (-aw / 2 + 0.4, -aw / 2 + 0.4, -L), (aw / 2 - 0.4, aw / 2 - 0.4, -L * 0.62),
               r=1.5, seg=1)
    rbx(arm, 'hand1', M_point, (-3.2, -3.2, -L - 5), (3.2, 3.2, -L + 0.5), skin, r=1.5, seg=1)
    rbx(arm, 'finger1', M_point, (-1.1, -1.1, -L - 10), (1.1, 1.1, -L - 4), skin, r=0.6, seg=1)


def build(ctx, fit='scaled'):
    if fit == 'desensi':
        ctx = rebody(ctx, DESENSI)
    skin = ctx.channel('skin')
    if ctx.pose == 'point':
        arm_point(ctx, skin)
        fixed_diagonal(ctx)
        return
    torso(ctx, ctx.channel('main'))
    for sx in (-1, 1):
        if ctx.seated:
            arm_seated(ctx, sx, skin)
        else:
            arm_standing(ctx, sx, skin)
    fixed_diagonal(ctx)
