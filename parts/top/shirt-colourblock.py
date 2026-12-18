"""Colourblock button shirt: eight white and navy body bands, a collar, a placket and a dark waist belt.

Wrapped from `torso_francesco` and the long-sleeve arms of `person()` (Francesco's shirt). The eight horizontal bands
alternate `main` (white) and `accent` (navy); the collar and the front placket are navy and white, and a
dark `belt` band closes the waist. The sleeves are white with navy forearms and cuffs, and `skin` is the
hands. Francesco is 1.88 m, so the seated arms do not follow the assembler's body scale exactly: the part also
ships a `fit` variant built on his body through lib/fit.py.
"""

from lib.fit import rebody
from lib.legacy_tess import fixed_diagonal
from lib.mesh import rbx

META = dict(
    id='shirt-colourblock', name='Colourblock button shirt', category='top',
    tags=['shirt', 'button', 'colourblock', 'stripes', 'long-sleeve'],
    author='room310', licence='CC0-1.0', legacy=True, layer=1, patterns=['plain'],
    options={'fit': ['scaled', 'francesco']},
    channels={
        'main': dict(label='White cloth', default='#dcdbd3', family='cloth'),
        'accent': dict(label='Navy cloth', default='#263249', family='cloth'),
        'belt': dict(label='Waist belt', default='#211f1f', family='cloth'),
        'skin': dict(label='Skin', default='#e8b592', family='skin'),
    },
)

FRANCESCO = dict(height=1.88, build='average', legs='average', head='standard')


def torso(ctx):
    main, accent, belt = ctx.channel('main'), ctx.channel('accent'), ctx.channel('belt')
    body = ctx.part('torso')
    M = ctx.M_torso
    lo = (-ctx.tw / 2, -ctx.td / 2, ctx.t0)
    hi = (ctx.tw / 2, ctx.td / 2, ctx.t1)
    n = 8
    hz = (hi[2] - lo[2]) / n
    for k in range(n):
        group = accent if k % 2 else main
        body.box('t%d' % k, (lo[0], lo[1], lo[2] + k * hz), (hi[0], hi[1], lo[2] + (k + 1) * hz),
                 group, M=M, rv=3, seg=1, rt=3 if k == n - 1 else 0)
    body.box('coll', (lo[0] + 6, hi[1] - 3, hi[2] - 3), (hi[0] - 6, hi[1] + 0.6, hi[2] + 1.5),
             accent, M=M)
    body.box('placket', (-1.2, hi[1], lo[2] + 2), (1.2, hi[1] + 0.5, hi[2] - 2), main, M=M)
    body.box('belt', (lo[0] - 0.2, lo[1] - 0.2, lo[2]), (hi[0] + 0.2, hi[1] + 0.2, lo[2] + 3),
             belt, M=M, rv=3, seg=1)


def arm_seated(ctx, sx, sleeve, cuff, skin):
    arm = ctx.part('arm-l' if sx < 0 else 'arm-r')
    xo = ctx.arm_x(sx)
    aw, t1 = ctx.aw, ctx.t1
    M = ctx.M_arm(sx)
    xh = sx * 10.5
    z_elbow = min(77, t1 - 6)
    rbx(arm, 'ua%d' % sx, M, (xo - aw / 2, -aw / 2, z_elbow), (xo + aw / 2, aw / 2 + 2, t1 - 0.5), sleeve,
        r=2, rt=3)
    rbx(arm, 'fa%d' % sx, M, (xo - aw / 2, 0.0, 76.5), (xo + aw / 2, 18, 76.5 + aw), cuff, r=1.5, seg=1)
    rbx(arm, 'fa2%d' % sx, M, (min(xo, xh * 1.25) - aw / 2 + 1, 16, 77),
        (max(xo, xh * 1.25) + aw / 2 - 1, 27, 77 + aw - 1), cuff, r=1.5, seg=1)
    rbx(arm, 'hand%d' % sx, M, (xh - 3.2, 26, 77.3), (xh + 3.2, 33, 81), skin, r=1.2, seg=1)


def arm_standing(ctx, sx, sleeve, cuff, skin):
    arm = ctx.part('arm-l' if sx < 0 else 'arm-r')
    xo = ctx.arm_x(sx)
    aw, t1, th, s = ctx.aw, ctx.t1, ctx.th, ctx.s
    M = ctx.M_arm(sx)
    zlo, zhi = t1 - th * 0.85, t1 - 0.5
    rbx(arm, 'ua%d' % sx, M, (xo - aw / 2, -aw / 2, zlo), (xo + aw / 2, aw / 2, zhi), sleeve, r=2, rt=3)
    if cuff != sleeve:
        rbx(arm, 'cuff%d' % sx, M, (xo - aw / 2 - 0.2, -aw / 2 - 0.2, zlo),
            (xo + aw / 2 + 0.2, aw / 2 + 0.2, t1 - th * 0.6), cuff, r=2)
    rbx(arm, 'hand%d' % sx, M, (xo - 3, -3, zlo - 6.5 * s), (xo + 3, 3, zlo + 0.5), skin, r=1.5, seg=1)


def build(ctx, fit='scaled'):
    if fit == 'francesco':
        ctx = rebody(ctx, FRANCESCO)
    sleeve, cuff, skin = ctx.channel('main'), ctx.channel('accent'), ctx.channel('skin')
    torso(ctx)
    for sx in (-1, 1):
        if ctx.seated:
            arm_seated(ctx, sx, sleeve, cuff, skin)
        else:
            arm_standing(ctx, sx, sleeve, cuff, skin)
    fixed_diagonal(ctx)
