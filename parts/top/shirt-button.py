"""Printed button shirt: the burgundy flannel body under the blazer, with two collar wings.

Wrapped from the shirt box and the two solid collar wings of `torso_elia` (Elia's look). The body samples
the `torso-front`, `torso-back`, `side` and `shoulder` cells of the atlas, and the runtime painter
`shirt-button` (src/lib/characters/paint/elia.ts) draws the dark red and black buffalo check into them,
texel for texel like `paint_shirt_elia` of the legacy atlas. Channel `collar` is the solid burgundy band
at the neck; no arms: the blazer owns the sleeves.
"""

from lib.legacy_tess import fixed_diagonal
from lib.mesh import rbx

META = dict(
    id='shirt-button', name='Printed button shirt', category='top',
    tags=['shirt', 'button', 'flannel', 'plaid', 'print'],
    author='room310', licence='CC0-1.0', legacy=True, layer=1, patterns=['plain'],
    channels={
        'main': dict(label='Shirt ground', default='#8a3340', family='cloth'),
        'collar': dict(label='Collar band', default='#64262e', family='cloth'),
    },
)


def build(ctx):
    atlas, collar = ctx.atlas, ctx.channel('collar')
    body = ctx.part('torso')
    M = ctx.M_torso
    lo = (-ctx.tw / 2, -ctx.td / 2, ctx.t0)
    hi = (ctx.tw / 2, ctx.td / 2, ctx.t1)
    rbx(body, 'shirt', M, (lo[0] + 3, lo[1] + 2, lo[2]), (hi[0] - 3, hi[1] - 0.2, hi[2]), atlas, r=2, rt=2)
    body.uv_box(atlas, dict(front='torso-front', back='torso-back', side='side',
                            top='shoulder', bottom='side'))
    for sx in (-1, 1):
        body.box('shc%d' % sx, (sx * 3.4 - 1.8, hi[1] - 0.5, hi[2] - 3), (sx * 3.4 + 1.8, hi[1] + 0.9, hi[2] + 1.5),
                 collar, M=M)
    fixed_diagonal(ctx)
