"""Heather crew-neck tee: the torso painted with a heather speckle and a neck rib, short sleeves, bare forearms.

Wrapped from Lorenzo's tee (`torso_lorenzo` and the short-sleeve arms of `person()`). The torso box
samples the `top` cells of the atlas, which the painter `tee-crew-heather` (src/lib/characters/paint/
lorenzo.ts) fills: the `main` colour with a sparse lighter and darker speckle on the chest and the back,
and a darker rib band under the neck. The collar band and the sleeves are flat `main`, the sleeve
hem and the seated upper arm are the darker `sleeve` channel (the legacy `l-tee-d`), `skin` is the bare
lower arm and the hand. Seated the forearms lie on the
desk, standing they hang; in the mug pose the right arm is the legacy swept arm bent forward with the
cup in its hand.

The mug is part of the `arm-r@mug` geometry (channel `mug`) because the assembler does not build the mug
item yet; when it does, drop the cylinder and the handle from the `mug` pose build below.
"""

from lib.arm import short_arm
from lib.legacy_tess import fixed_diagonal
from lib.sleeves import sleeved_arms

META = dict(
    id='tee-crew-heather', name='Heather crew-neck tee', category='top',
    tags=['tee', 'short-sleeve', 'heather'],
    author='room310', licence='CC0-1.0', legacy=True, layer=1, patterns=['plain'],
    poses=['seated', 'stand', 'mug'],
    channels={
        'main': dict(label='Cloth', default='#8e8f91', family='cloth'),
        'sleeve': dict(label='Sleeve hem', default='#797a7c', family='cloth'),
        'skin': dict(label='Skin', default='#e8b592', family='skin'),
        'mug': dict(label='Mug', default='#b4463d', family='cloth'),
    },
)


def build(ctx):
    main, skin = ctx.channel('main'), ctx.channel('skin')
    if ctx.pose == 'mug':
        # both arms are the legacy swept tubes: the right forearm bent 35 degrees out with the cup in the hand,
        # the left one a straight tube (the inked forearm is the tattoo part's shell over it)
        look = dict(short_sleeve=0.45, skin=skin, mugcol=ctx.channel('mug'), hand_scale=1.0)
        short_arm(ctx.part('arm-r'), 'arm1', 1, ctx.aw, main, skin, None, 0.45, look, False, 'mug',
                  ctx.th, ctx.shoulder_z, ctx.M)
        short_arm(ctx.part('arm-l'), 'arm-1', -1, ctx.aw, main, skin, None, 0.45, look, False, 'mug',
                  ctx.th, ctx.shoulder_z, ctx.M)
        fixed_diagonal(ctx)
        return
    torso = ctx.part('torso')
    M = ctx.M_torso
    lo = (-ctx.tw / 2, -ctx.td / 2, ctx.t0)
    hi = (ctx.tw / 2, ctx.td / 2, ctx.t1)
    torso.box('tee', lo, hi, ctx.atlas, M=M, rv=3, rt=3, seg=1)
    torso.uv_box(ctx.atlas, dict(front='torso-front', back='torso-back', side='side', top='shoulder',
                                 bottom='side'))
    # crew-neck rib: a low band round the neck, the skin above it
    torso.box('collar', (lo[0] + 6, lo[1] + 3, hi[2] - 2.2), (hi[0] - 6, hi[1] + 0.5, hi[2] + 1.6),
              main, M=M, rv=2, seg=1)
    sleeved_arms(ctx, sleeve=main, hem=ctx.channel('sleeve'), bare=skin, skin=skin, short=0.45)
    fixed_diagonal(ctx)
