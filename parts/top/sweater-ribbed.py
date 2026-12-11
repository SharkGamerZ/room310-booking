"""Green-grey ribbed crew-neck sweater with a dark lanyard: long sleeves, ribbed collar and waist.

Wrapped from `torso_pontarelli` and the long-sleeve arms of `person()` (Pontarelli's look), body
unchanged; option `fit` is `scaled` (reference body, scaled by the assembler) or `pontarelli` (body
numbers of his 1.80 m slim figure, so the torso, sleeves and hands keep their real positions).
The torso is one rounded block in `main`, with a rib at the waist, a thin crew collar and the dark
lanyard: two straps from the neck meeting at a clip and a small light badge. Seated the forearms lie
on the desk in the darker `trim` and the hands are skin; standing the sleeves hang with a darker cuff
over each wrist. No mug pose: he is a visitor and only shows seated and standing.
"""

import math

from mathutils import Matrix

from lib.fit import rebody
from lib.legacy_tess import fixed_diagonal
from lib.mesh import rbx

META = dict(
    id='sweater-ribbed', name='Ribbed sweater', category='top',
    tags=['sweater', 'jumper', 'knit', 'crew-neck', 'long-sleeve', 'lanyard'],
    author='room310', licence='CC0-1.0', legacy=True, layer=1, patterns=['plain'],
    options={'fit': ['scaled', 'pontarelli']},
    channels={
        'main': dict(label='Sweater', default='#87927a', family='cloth'),
        'trim': dict(label='Collar, ribs and cuffs', default='#707b64', family='cloth'),
        'lanyard': dict(label='Lanyard strap', default='#74403b', family='cloth'),
        'badge': dict(label='Badge', default='#e0ded5', family='cloth'),
        'clip': dict(label='Lanyard clip', default='#211f1f', family='cloth'),
        'skin': dict(label='Skin', default='#d09e73', family='skin'),
    },
)

PONTARELLI = dict(height=1.8, build='slim', legs='average', head='standard')


def torso(ctx, fit_ctx, main, trim, lanyard, badge, clip):
    body = ctx.part('torso')
    M = fit_ctx.M_torso
    lo = (-fit_ctx.tw / 2, -fit_ctx.td / 2, fit_ctx.t0)
    hi = (fit_ctx.tw / 2, fit_ctx.td / 2, fit_ctx.t1)
    rbx(body, 't', M, lo, hi, main, r=3, rt=3)
    body.box('coll', (lo[0] + 6, lo[1] + 2, hi[2] - 2.0),
             (hi[0] - 6, hi[1] + 0.8, hi[2] + 2.0), trim, M=M, rv=1.5, seg=1)
    body.box('band', (lo[0] - 0.25, lo[1] - 0.25, lo[2]),
             (hi[0] + 0.25, hi[1] + 0.25, lo[2] + 3.2), trim, M=M, rv=3.0, seg=1)
    th = hi[2] - lo[2]
    zb = fit_ctx.t0 + th * 0.50
    for sx in (-1, 1):
        x0, z0 = sx * 4.4, hi[2] - 0.5
        x1, z1 = sx * 0.9, zb + 3.2
        length = math.hypot(x1 - x0, z1 - z0)
        ang = math.atan2(x1 - x0, z1 - z0)
        Mseg = (M @ Matrix.Translation(((x0 + x1) / 2, hi[1] + 0.25, (z0 + z1) / 2))
                @ Matrix.Rotation(ang, 4, 'Y'))
        body.box('strap%d' % sx, (-0.7, -0.35, -length / 2), (0.7, 0.35, length / 2),
                 lanyard, M=Mseg)
    body.box('clip', (-1.1, hi[1] + 0.1, zb + 2.6), (1.1, hi[1] + 0.9, zb + 4.4), clip, M=M)
    body.box('badge', (-2.6, hi[1] + 0.1, zb - 4.2), (2.6, hi[1] + 1.0, zb + 2.8), badge, M=M,
             rv=0.5, seg=1)


def arm_seated(ctx, fit_ctx, sx, main, trim, skin):
    arm = ctx.part('arm-l' if sx < 0 else 'arm-r')
    xo = fit_ctx.arm_x(sx)
    aw, t1 = fit_ctx.aw, fit_ctx.t1
    M = fit_ctx.M_arm(sx)
    xh = sx * 10.5
    z_elbow = min(77, t1 - 6)
    rbx(arm, 'ua%d' % sx, M, (xo - aw / 2, -aw / 2, z_elbow), (xo + aw / 2, aw / 2 + 2, t1 - 0.5),
        main, r=2, rt=3)
    rbx(arm, 'fa%d' % sx, M, (xo - aw / 2, 0.0, 76.5), (xo + aw / 2, 18, 76.5 + aw), trim,
        r=1.5, seg=1)
    rbx(arm, 'fa2%d' % sx, M, (min(xo, xh * 1.25) - aw / 2 + 1, 16, 77),
        (max(xo, xh * 1.25) + aw / 2 - 1, 27, 77 + aw - 1), trim, r=1.5, seg=1)
    rbx(arm, 'hand%d' % sx, M, (xh - 3.2, 26, 77.3), (xh + 3.2, 33, 81), skin, r=1.2, seg=1)


def arm_standing(ctx, fit_ctx, sx, main, trim, skin):
    arm = ctx.part('arm-l' if sx < 0 else 'arm-r')
    xo = fit_ctx.arm_x(sx)
    aw, t1, th, s = fit_ctx.aw, fit_ctx.t1, fit_ctx.th, fit_ctx.s
    M = fit_ctx.M_arm(sx)
    zlo, zhi = t1 - th * 0.85, t1 - 0.5
    rbx(arm, 'ua%d' % sx, M, (xo - aw / 2, -aw / 2, zlo), (xo + aw / 2, aw / 2, zhi), main, r=2, rt=3)
    rbx(arm, 'cuff%d' % sx, M, (xo - aw / 2 - 0.2, -aw / 2 - 0.2, zlo),
        (xo + aw / 2 + 0.2, aw / 2 + 0.2, t1 - th * 0.6), trim, r=2)
    rbx(arm, 'hand%d' % sx, M, (xo - 3, -3, zlo - 6.5 * s), (xo + 3, 3, zlo + 0.5), skin,
        r=1.5, seg=1)


def build(ctx, fit='scaled'):
    main, trim = ctx.channel('main'), ctx.channel('trim')
    lanyard, badge, clip = ctx.channel('lanyard'), ctx.channel('badge'), ctx.channel('clip')
    skin = ctx.channel('skin')
    fit_ctx = rebody(ctx, PONTARELLI) if fit == 'pontarelli' else ctx
    torso(ctx, fit_ctx, main, trim, lanyard, badge, clip)
    for sx in (-1, 1):
        if fit_ctx.seated:
            arm_seated(ctx, fit_ctx, sx, main, trim, skin)
        else:
            arm_standing(ctx, fit_ctx, sx, main, trim, skin)
    fixed_diagonal(ctx)
