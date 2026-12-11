"""Khaki short-sleeve polo: a clean body, low collar, three-button placket and ribbed hem.

Wrapped from `torso_taha` and the short-sleeve arms of `person()` (Taha's look), body unchanged,
with the legacy fixed diagonal. Seated the upper arm and its hem band take the darker `trim` tone
(the legacy seated sleeve used `t-polo-d`), standing they take `main` with the dark hem; the bare
forearm and the hand are `skin`. In the mug pose the right arm is the legacy swept `short_arm` tube
with the cup in its hand (channel `mug`), because the assembler does not build the mug item yet.

Option `fit`: `scaled` (the reference body, scaled by the assembler) or `taha` (the polo and arms
built on his own broad body, so the fixed hand and sleeve offsets stay the legacy ones).
"""

from lib.arm import short_arm
from lib.fit import rebody
from lib.legacy_tess import fixed_diagonal
from lib.mesh import rbx

META = dict(
    id='polo', name='Polo shirt', category='top', tags=['polo', 'short-sleeve', 'collared'],
    author='room310', licence='CC0-1.0', legacy=True, layer=1, patterns=['plain'],
    poses=['seated', 'stand', 'mug'],
    options={'fit': ['scaled', 'taha']},
    channels={
        'main': dict(label='Polo', default='#b8ab8c', family='cloth'),
        'trim': dict(label='Collar, placket, hem', default='#948a6f', family='cloth'),
        'buttons': dict(label='Buttons', default='#dfe0d9', family='cloth'),
        'skin': dict(label='Skin', default='#c08a63', family='skin'),
        'mug': dict(label='Mug', default='#b4463d', family='cloth'),
    },
)

TAHA = dict(height=1.78, build='broad', legs='average', head='standard')

SEAT_PAD = 0.6
SHORT = 0.85


def torso(body, main, trim, buttons):
    p = body.part('torso')
    M = body.M_torso
    lo = (-body.tw / 2, -body.td / 2, body.t0)
    hi = (body.tw / 2, body.td / 2, body.t1)
    tw = hi[0] - lo[0]
    rbx(p, 't', M, lo, hi, main, r=3, rt=3)
    # collar: a low band round the neck with a slightly darker under-edge
    p.box('coll', (lo[0] + 6, lo[1], hi[2] - 2.4),
          (hi[0] - 6, hi[1] + 0.9, hi[2] + 2.2), trim, M=M, rv=1.5, seg=1)
    p.box('collx', (lo[0] + 6.5, hi[1] + 0.9, hi[2] - 2.4),
          (hi[0] - 6.5, hi[1] + 1.25, hi[2] + 1.5), main, M=M)
    # placket down the chest, with three buttons close to the collar
    placket_top = hi[2] - 0.6
    placket_bot = hi[2] - 12.5
    p.box('placket', (-1.7, hi[1], placket_bot),
          (1.7, hi[1] + 0.55, placket_top), trim, M=M)
    for k in range(3):
        z = placket_top - 3.0 - k * 2.8
        p.box('btn%d' % k, (-0.65, hi[1] + 0.55, z),
              (0.65, hi[1] + 0.95, z + 1.3), buttons, M=M)
    # ribbed hem band at the waist: a darker band with fine vertical ribs
    p.box('band', (lo[0] - 0.25, lo[1] - 0.25, lo[2]),
          (hi[0] + 0.25, hi[1] + 0.25, lo[2] + 3.4), trim, M=M,
          rv=3.0, seg=1)
    for k in range(3):
        x = -tw * 0.30 + k * tw * 0.30
        p.box('rib%d' % k, (x - 0.35, hi[1] - 0.1, lo[2] + 0.4),
              (x + 0.35, hi[1] + 0.35, lo[2] + 3.0), main, M=M)


def arm_seated(body, sx, arm, main, trim, skin):
    xo = body.arm_x(sx)
    aw, t1 = body.aw, body.t1
    M = body.M_arm(sx)
    xh = sx * 10.5
    fz = body.armZ - 76.5
    z_elbow = min(77, t1 - 6)
    fa_top = 76.5 + fz + aw
    fa2_top = 77 + fz + aw - 1
    hand_top = 81 + fz
    rbx(arm, 'ua%d' % sx, M, (xo - aw / 2, -aw / 2, z_elbow),
        (xo + aw / 2, aw / 2 + 2, t1 - 0.5), trim, r=2, rt=3)
    rbx(arm, 'hem%d' % sx, M, (xo - aw / 2 - SEAT_PAD - 0.25, -aw / 2 - SEAT_PAD - 0.25, z_elbow - 0.3),
        (xo + aw / 2 + SEAT_PAD + 0.25, aw / 2 + SEAT_PAD + 0.7, z_elbow + 3.0), trim, r=1.0, seg=1)
    rbx(arm, 'fa%d' % sx, M, (xo - aw / 2, 0.0, 76.5 + fz),
        (xo + aw / 2, 18, fa_top), skin, r=1.5, seg=1)
    rbx(arm, 'fa2%d' % sx, M, (min(xo, xh * 1.25) - aw / 2 + 1, 16, 77 + fz),
        (max(xo, xh * 1.25) + aw / 2 - 1, 27, fa2_top), skin, r=1.5, seg=1)
    rbx(arm, 'hand%d' % sx, M, (xh - 3.6, 25.5, 77.0 + fz),
        (xh + 3.6, 35.0, max(hand_top, 82.0 + fz)), skin, r=1.2, seg=1)


def arm_standing(body, sx, arm, main, trim, skin):
    xo = body.arm_x(sx)
    aw, t1, th, s = body.aw, body.t1, body.th, body.s
    M = body.M_arm(sx)
    zlo, zhi = t1 - th * 0.85, t1 - 0.5
    elbow = zlo + (zhi - zlo) * 0.48
    zs = zhi - (zhi - elbow) * SHORT
    yhi = aw / 2
    xa, xb = sorted((xo - sx * aw / 2, xo + sx * (aw / 2 + SEAT_PAD)))
    rbx(arm, 'ua%d' % sx, M, (xa, -aw / 2 - SEAT_PAD, zs),
        (xb, yhi + SEAT_PAD, zhi), main, r=2, rt=3)
    hx0, hx1 = sorted((xo - sx * (aw / 2 + SEAT_PAD + 0.45),
                       xo + sx * (aw / 2 + SEAT_PAD + 0.45)))
    rbx(arm, 'hem%d' % sx, M, (hx0, -aw / 2 - SEAT_PAD - 0.45, zs),
        (hx1, yhi + SEAT_PAD + 0.45, zs + 1.4), trim, r=0.8, seg=1)
    rbx(arm, 'ba%d' % sx, M, (xo - aw / 2, -aw / 2, zlo),
        (xo + aw / 2, yhi, zs + 1.0), skin, r=1.5, rt=0, seg=1)
    rbx(arm, 'hand%d' % sx, M, (xo - 3, -3, zlo - 6.5 * s),
        (xo + 3, 3, zlo + 0.5), skin, r=1.5, seg=1)


def build(ctx, fit='scaled'):
    body = rebody(ctx, TAHA) if fit == 'taha' else ctx
    main, trim, skin = ctx.channel('main'), ctx.channel('trim'), ctx.channel('skin')
    if ctx.pose == 'mug':
        look = dict(short_sleeve=SHORT, hand_scale=body.handLen / 7.0,
                    skin=skin, mugcol=ctx.channel('mug'))
        short_arm(ctx.part('arm-r'), 'taha', 1, body.aw, main, skin, None, SEAT_PAD,
                  look, False, 'mug', body.th, body.shoulder_z, body.M_arm(1))
        fixed_diagonal(ctx)
        return
    torso(body, main, trim, ctx.channel('buttons'))
    for sx in (-1, 1):
        arm = ctx.part('arm-l' if sx < 0 else 'arm-r')
        if body.seated:
            arm_seated(body, sx, arm, main, trim, skin)
        else:
            arm_standing(body, sx, arm, main, trim, skin)
    fixed_diagonal(ctx)
