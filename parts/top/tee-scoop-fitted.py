"""Fitted short-sleeved tee with a soft scoop neckline in a rib frame.

Wrapped from `torso_chiara` of the legacy export (Chiara's white tee) and the short-sleeve arms of
`person()`. The tee hangs over the hip, pinches gently at the waist and has a modest bust of two soft
volumes under the cloth. Low on the chest a small skin dip sits inside a proud rib frame, so the
fabric surrounds it on every side, with a darker cleft line down its middle and a small gold pendant
in it; above that a low rib band runs round the neck. The part owns the torso volume (without the
trouser waistband, that is the bottom's) and both short-sleeved arms with their hands: seated (forearms
on the desk), hanging and the mug pose (the swept arms of the legacy export, the right one with the cup in the
hand; the room's own mug is not an assembler item yet, so the cup is baked here and M12 or R1 drops it
when the assembler adds one).

Channels: `main` is the cloth, `hem` the darker sleeve hem (and the whole upper arm seated), `rib` the
neck band and the frame of the dip, `cleft` the shadow line in the dip, `pendant` the necklace pendant,
`mug` the cup (mug pose only), `skin` the bare lower arm, the hands and the dip (bound to the skin).
Option `fit`: `scaled` (the reference arms, scaled by the assembler) or `chiara` (arms built on her body).
"""

from lib.arm import short_arm
from lib.fit import rebody
from lib.sleeves import sleeved_arms

META = dict(
    id='tee-scoop-fitted', name='Fitted scoop tee', category='top',
    tags=['tee', 'short-sleeve', 'fitted', 'scoop'],
    author='room310', licence='CC0-1.0', legacy=True, layer=1, patterns=['plain'],
    poses=['seated', 'stand', 'mug'],
    options={'fit': ['scaled', 'chiara'], 'stance': ['seated', 'stand']},
    channels={
        'main': dict(label='Cloth', default='#e6e6df', family='cloth'),
        'hem': dict(label='Sleeve hem', default='#cdcec7', family='cloth'),
        'rib': dict(label='Rib', default='#dfe0d9', family='cloth'),
        'cleft': dict(label='Cleft', default='#d4977a', family='cloth'),
        'pendant': dict(label='Pendant', default='#e9bb3a', family='cloth'),
        'mug': dict(label='Mug', default='#e2e2da', family='cloth'),
        'skin': dict(label='Skin', default='#e8b592', family='skin'),
    },
)


CHIARA = dict(height=1.5, build='curvy', legs='average', head='soft')


def build(ctx, fit='scaled', stance='seated'):
    main, hem, rib = ctx.channel('main'), ctx.channel('hem'), ctx.channel('rib')
    skin = ctx.channel('skin')
    # `fit=chiara`: everything is built on her own body. The torso is shared by every pose but her torso is
    # longer seated (35 cm) than standing (28 cm), so it is built once per `stance` (the assembler picks the
    # stance from the pose); the arms are built only in the pose they belong to
    if fit == 'chiara':
        body_ctx = rebody(ctx, CHIARA, 'seated' if stance == 'seated' else 'stand')
        arms_here = (stance == 'seated') == (ctx.pose == 'seated')
        arm_ctx = rebody(ctx, CHIARA)
    else:
        body_ctx, arms_here, arm_ctx = ctx, True, ctx
    if ctx.pose == 'mug':
        # the swept mug arm is only baked for her body; the scaled variant falls back to the hanging arm
        if fit == 'chiara' and arms_here:
            _mug_arm(arm_ctx, main, skin, 0.9)
        return
    _torso(body_ctx, main, rib, skin)
    if arms_here:
        sleeved_arms(arm_ctx, sleeve=main, hem=hem, bare=skin, skin=skin, short=0.55, pad=0.55)


def _torso(ctx, main, rib, skin):
    torso = ctx.part('torso')
    M = ctx.M_torso
    sw = ctx.sw
    lo = (-ctx.tw / 2, -ctx.td / 2, ctx.t0)
    hi = (ctx.tw / 2, ctx.td / 2, ctx.t1)
    tw = hi[0] - lo[0]
    th = hi[2] - lo[2]
    hip_w = tw * 1.26
    waist_w = tw * 0.92
    waist_top = lo[2] + th * 0.60
    chest_bottom = waist_top + 4.5 * sw
    # The tee: hem over the hip, a gentle pinch at the waist, chest above.
    torso.box('teehip', (-hip_w / 2, lo[1] - 0.2, lo[2] + 1.8), (hip_w / 2, hi[1] + 0.2, waist_top + 0.5),
              main, M=M, rv=3.0, rb=2.0, seg=1)
    torso.box('waist', (-waist_w / 2, lo[1], waist_top - 0.8), (waist_w / 2, hi[1], chest_bottom + 0.6),
              main, M=M, rv=2.5, seg=1)
    torso.box('tee', (-tw / 2, lo[1], chest_bottom - 1.2), (tw / 2, hi[1], hi[2]), main, M=M,
              rv=3.0, rt=3.0, seg=1)
    for sx in (-1, 1):
        cx = sx * 3.6 * sw
        torso.box('bust%d' % sx, (cx - 3.2 * sw, hi[1] - 0.6, hi[2] - 13.5 * sw),
                  (cx + 3.2 * sw, hi[1] + 1.8 * sw, hi[2] - 6.0 * sw), main, M=M,
                  rv=2.2, rt=2.2, rb=2.2, seg=1)
    # Crew-neck rib: a low band round the neck, the skin neck above it.
    torso.box('collar', (-tw / 2 + 6, lo[1] + 3, hi[2] - 2.2), (tw / 2 - 6, hi[1] + 0.5, hi[2] + 1.4),
              rib, M=M, rv=2, seg=1)
    # A soft scoop neckline: a small skin dip low on the chest inside a rib frame, a darker cleft line
    # down its middle, a small gold pendant in the dip (plain boxes: the triangle budget is tight).
    nz0, nz1 = hi[2] - 3.6 * sw, hi[2] + 0.6
    ny = hi[1] + 1.0 * sw
    torso.box('neckhem', (-3.0 * sw, hi[1] - 0.1, nz0 - 1.2 * sw), (3.0 * sw, ny + 0.1, nz1), rib, M=M)
    torso.box('scoop', (-1.25 * sw, hi[1] - 0.2, nz0), (1.25 * sw, ny + 0.2, nz1), skin, M=M)
    torso.box('cleft', (-0.3 * sw, ny + 0.15, nz0 + 0.3 * sw), (0.3 * sw, ny + 0.35, nz0 + 2.0 * sw),
              ctx.channel('cleft'), M=M)
    torso.box('pendant', (-0.6, ny + 0.4, nz0 - 0.2), (0.6, ny + 0.8, nz0 + 1.0), ctx.channel('pendant'), M=M)


def _mug_arm(ctx, main, skin, hand_scale):
    """Both swept arms of the mug pose (legacy `short_arm`), built in the shoulder frame: the right one bent
    forward with the cup, the left one a straight tube."""
    look = dict(short_sleeve=0.55, hand_scale=hand_scale, skin=skin, mugcol=ctx.channel('mug'))
    short_arm(ctx.part('arm-r'), 'arm', 1, ctx.aw, main, skin, None, 0.55, look, False, 'mug', ctx.th,
              ctx.shoulder_z, ctx.M)
    short_arm(ctx.part('arm-l'), 'arm-', -1, ctx.aw, main, skin, None, 0.55, look, False, 'mug', ctx.th,
              ctx.shoulder_z, ctx.M)
