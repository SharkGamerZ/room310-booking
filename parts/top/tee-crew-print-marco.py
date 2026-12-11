"""Printed crew-neck tee with black long sleeves and a black fanny pack.

Wrapped from `torso_marco` and the short-sleeve arms of `person()` (Marco's look). The torso box
samples the `top` cells of the atlas, which the painter `tee-crew-print-marco`
(src/lib/characters/paint/marco.ts) fills: the light grey body with a faint heather, the darker neck
rib, the two rows of blocky dark letters and the small round skull emblem on the chest. The collar
band is `collar`, the short sleeves `main` with a darker `sleeve` hem, the long black forearms
`cuff`, the hands `skin`. The fanny pack at the waist is part of the garment: `bag` for the strap and
the body, `bag-dark` for the zip line, `neon` for the lime pull. Seated the forearms lie on the desk,
standing they hang; in the mug pose the right arm is the legacy swept tube bent forward with the cup
in its hand.

The mug is part of the `arm-r@mug` geometry (channel `mug`) because the assembler does not build the
mug item yet; when it does, drop the cylinder and the handle from the `mug` pose build below.
"""

from lib.arm import short_arm
from lib.legacy_tess import fixed_diagonal
from lib.mesh import rbx
from lib.sleeves import sleeved_arms

META = dict(
    id='tee-crew-print-marco', name='Printed crew-neck tee', category='top',
    tags=['tee', 'short-sleeve', 'print', 'fanny-pack'],
    author='room310', licence='CC0-1.0', legacy=True, layer=1, patterns=['plain'],
    poses=['seated', 'stand', 'mug'],
    channels={
        'main': dict(label='Tee', default='#b9b9b6', family='cloth'),
        'sleeve': dict(label='Sleeve hem and seated upper arm', default='#8c8c89', family='cloth'),
        'cuff': dict(label='Long black sleeves', default='#252528', family='cloth'),
        'collar': dict(label='Neck rib', default='#9c9c98', family='cloth'),
        'bag': dict(label='Fanny pack and strap', default='#1f1f22', family='cloth'),
        'bag-dark': dict(label='Fanny pack zip line', default='#333338', family='cloth'),
        'neon': dict(label='Zip pull', default='#bcd43e', family='cloth'),
        'skin': dict(label='Skin', default='#e8b592', family='skin'),
        'mug': dict(label='Mug', default='#4776ae', family='cloth'),
    },
)


def torso(ctx, collar, bag, bag_dark, neon):
    body = ctx.part('torso')
    M = ctx.M_torso
    lo = (-ctx.tw / 2, -ctx.td / 2, ctx.t0)
    hi = (ctx.tw / 2, ctx.td / 2, ctx.t1)
    rbx(body, 't', M, lo, hi, ctx.atlas, r=3, rt=3, seg=1)
    body.uv_box(ctx.atlas, dict(front='torso-front', back='torso-back', side='side', top='shoulder',
                                bottom='side'))
    body.box('coll', (lo[0] + 7, lo[1] + 3, hi[2] - 1.5),
             (hi[0] - 7, hi[1] + 0.4, hi[2] + 1.5), collar, M=M, rv=2, seg=1)
    # Black fanny pack at the waist front, with a thin strap running all the
    # way round the waist. A small lime pull sits on the zip.
    body.box('strap', (lo[0] - 0.25, lo[1] - 0.25, lo[2] + 6.2),
             (hi[0] + 0.25, hi[1] + 0.25, lo[2] + 8.0), bag, M=M,
             rv=2.4, seg=1)
    body.box('bag', (lo[0] + 8.0, hi[1] + 0.1, lo[2] + 1.2),
             (hi[0] - 8.0, hi[1] + 4.4, lo[2] + 9.4), bag, M=M,
             rv=2.5, rt=2.2, rb=2.2, seg=1)
    body.box('zipline', (lo[0] + 8.7, hi[1] + 4.4, lo[2] + 5.6),
             (hi[0] - 8.7, hi[1] + 4.8, lo[2] + 6.5), bag_dark, M=M)
    body.box('neon', (hi[0] - 16.0, hi[1] + 4.4, lo[2] + 5.4),
             (hi[0] - 14.0, hi[1] + 4.9, lo[2] + 7.2), neon, M=M, rv=0.4, seg=1)


def build(ctx):
    main, skin = ctx.channel('main'), ctx.channel('skin')
    if ctx.pose == 'mug':
        # both arms are the legacy swept tubes: the right forearm bent 35 degrees out with the cup in the hand,
        # the left one a straight tube
        look = dict(short_sleeve=0.46, skin=skin, mugcol=ctx.channel('mug'), hand_scale=1.0)
        short_arm(ctx.part('arm-r'), 'arm1', 1, ctx.aw, main, ctx.channel('cuff'), None, 0.45, look,
                  False, 'mug', ctx.th, ctx.shoulder_z, ctx.M)
        short_arm(ctx.part('arm-l'), 'arm-1', -1, ctx.aw, main, ctx.channel('cuff'), None, 0.45, look,
                  False, 'mug', ctx.th, ctx.shoulder_z, ctx.M)
        fixed_diagonal(ctx)
        return
    torso(ctx, ctx.channel('collar'), ctx.channel('bag'), ctx.channel('bag-dark'),
          ctx.channel('neon'))
    sleeved_arms(ctx, sleeve=main, hem=ctx.channel('sleeve'), bare=ctx.channel('cuff'),
                 skin=skin, short=0.46)
    fixed_diagonal(ctx)
