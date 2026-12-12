"""Breton top: a long, boat-necked top with navy and cream stripes round the body and the sleeves.

The torso and the sleeves sample the atlas (pattern `stripes-h`, a 12 cm period) so the rings go round
the arms too; the sleeves reach three quarters of the way to the wrist and the forearm stays bare. A
wide boat neck band. Channel `main` is the cream, `trim` the neck band; the navy stripe is the pattern
colour `b` (painter `breton-stripes` supplies navy when the look gives none), `skin` the forearms.
"""

from lib import topkit

META = dict(
    id='breton-stripes', name='Breton stripes', category='top',
    tags=['stripes', 'breton', 'three-quarter', 'boat-neck'],
    author='room310', licence='CC0-1.0', layer=1, patterns=['stripes-h'],
    channels={
        'main': dict(label='Cream stripe', default='#ece6d6', family='cloth'),
        'trim': dict(label='Neck band', default='#1f3358', family='cloth'),
        'skin': dict(label='Skin', default='#e8b592', family='skin'),
    },
)


def build(ctx):
    trim, skin = ctx.channel('trim'), ctx.channel('skin')
    atlas = ctx.atlas
    torso = ctx.part('torso')
    M = ctx.M_torso
    lo, hi = topkit.shell(ctx, atlas, o=0.6, stripes=True)
    t1, tw = ctx.t1, ctx.tw
    # boat neck: a wide, low band straight across the collarbones
    torso.box('boat', (-tw / 2 + 3.6, lo[1] + 2.4, t1 - 1.9), (tw / 2 - 3.6, hi[1] + 0.3, t1 + 1.3), trim, M=M,
              rv=1.2, seg=1)
    topkit.arms(ctx, atlas, skin, reach='three-quarter', pad=0.5, stripes=True)
