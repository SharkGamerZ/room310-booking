"""Crew-neck tee with a banana print: the torso block, a collar band, a modelled banana and long-hem short sleeves.

Wrapped from `torso_saverio` and the short-sleeve box arms of `person()` (Saverio's blue banana tee). The banana
is modelled, not painted: a tapered crescent of nine small slabs, thick in the middle and thin at the tips, so the
chest reads as a banana rather than a squiggle, with a dark stem and tip at the two ends. The sleeves reach mid
upper arm (85 % of the upper arm) with a darker, fatter hem so the cloth step survives the room-size pixel pass.
The id is specific because `tee-crew-print` belongs to Lorenzo's tee. The part owns the torso volume and both
arms with their hands, seated (forearms on the desk) and standing (hanging). Channels: `main` is the cloth, `sleeve`
the darker sleeve hem and the seated upper arm, `banana` the print, `skin` the bare lower arm and the hands. The
stem and tip are the fixed legacy dark.
"""

import math

from mathutils import Matrix

from lib.legacy_tess import fixed_diagonal
from lib.sleeves import sleeved_arms

META = dict(
    id='tee-crew-print-banana', name='Banana-print crew-neck tee', category='top',
    tags=['tee', 'short-sleeve', 'print'],
    author='room310', licence='CC0-1.0', legacy=True, layer=1, patterns=['plain'],
    channels={
        'main': dict(label='Cloth', default='#779dbe', family='cloth'),
        'sleeve': dict(label='Sleeve hem', default='#6386a5', family='cloth'),
        'banana': dict(label='Banana', default='#e2be2a', family='cloth'),
        'skin': dict(label='Skin', default='#e8b592', family='skin'),
    },
)

# the legacy dark of the stem and the tip (the `boot` material)
DARK = '#211f1f'


def build(ctx):
    main, skin = ctx.channel('main'), ctx.channel('skin')
    banana = ctx.channel('banana')
    stem = ctx.fx('stem', DARK)
    torso = ctx.part('torso')
    M = ctx.M_torso
    lo = (-ctx.tw / 2, -ctx.td / 2, ctx.t0)
    hi = (ctx.tw / 2, ctx.td / 2, ctx.t1)
    torso.box('tee', lo, hi, main, M=M, rv=3, rt=3, seg=1)
    torso.box('collar', (lo[0] + 7, lo[1] + 3, hi[2] - 1.5), (hi[0] - 7, hi[1] + 0.4, hi[2] + 1.5), main, M=M)
    # banana print: a tapered crescent of small slabs, thick in the middle and thin at the tips
    th = hi[2] - lo[2]
    zc = lo[2] + th * 0.55
    n = 9
    for k in range(n):
        t = -1.0 + 2.0 * k / (n - 1)
        x = 0.5 + 3.1 * t * t
        z = zc + 7.0 * t
        ang = math.atan2(6.2 * t, 7.0)
        w = 2.45 * (1.0 - 0.62 * t * t)
        Mseg = M @ Matrix.Translation((x, hi[1], z)) @ Matrix.Rotation(ang, 4, 'Y')
        torso.box('ban%d' % k, (-w / 2, 0.0, -1.35), (w / 2, 0.62, 1.35), banana, M=Mseg)
    torso.box('banstem', (3.0, hi[1], zc + 7.6), (4.4, hi[1] + 0.55, zc + 9.3), stem, M=M)
    torso.box('bantip', (2.8, hi[1], zc - 9.1), (3.9, hi[1] + 0.55, zc - 7.4), stem, M=M)
    sleeved_arms(ctx, sleeve=main, hem=ctx.channel('sleeve'), bare=skin, skin=skin, short=0.85, pad=0.55)
    fixed_diagonal(ctx)
