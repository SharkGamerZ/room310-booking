"""Soft grey sneakers: a rounded shoe block on a flat sole, one pair.

Wrapped from the legacy `person()` shoe code, the same shoes as `sneakers-low`, with a baked fit: option
`fit` is `scaled` (reference shoes, scaled by the assembler) or `chiara` (shoes built on her body, so the
foot keeps its real length and height). Channel `main` is the upper, `sole` the sole.
"""

from lib.fit import rebody
from lib.legacy_tess import fixed_diagonal
from lib.mesh import rbx

META = dict(
    id='sneakers-soft', name='Soft sneakers', category='shoes', tags=['sneakers', 'casual'],
    author='room310', licence='CC0-1.0', legacy=True, layer=1,
    options={'fit': ['scaled', 'chiara']},
    channels={
        'main': dict(label='Upper', default='#bec0bc', family='cloth'),
        'sole': dict(label='Sole', default='#e3e3db', family='cloth'),
    },
)

CHIARA = dict(height=1.5, build='curvy', legs='average', head='soft')


def build(ctx, fit='scaled'):
    if fit == 'chiara':
        ctx = rebody(ctx, CHIARA)
    shoe, sole = ctx.channel('main'), ctx.channel('sole')
    legs = ctx.part('legs')
    M = ctx.M_root
    td, s = ctx.td, ctx.s
    for sx in (-1, 1):
        xa, xb = ctx.leg_x(sx)
        if ctx.seated:
            rbx(legs, 'shoe%d' % sx, M, (xa - 0.5, td / 2 + 11 * s, 2), (xb + 0.5, td / 2 + 29 * s, 10),
                shoe, r=2.5, rt=2.5, seg=1)
            legs.box('sole%d' % sx, (xa - 0.5, td / 2 + 11 * s, 0.5), (xb + 0.5, td / 2 + 29 * s, 2.5),
                     sole, M=M)
        else:
            rbx(legs, 'shoe%d' % sx, M, (xa - 0.6, -td / 2 + 0.5, 1.2), (xb + 0.6, td / 2 + 7 * s, 8),
                shoe, r=2.5, rt=2.5, seg=1)
            legs.box('sole%d' % sx, (xa - 0.6, -td / 2 + 0.5, 0), (xb + 0.6, td / 2 + 7 * s, 1.4),
                     sole, M=M)
    fixed_diagonal(ctx)
