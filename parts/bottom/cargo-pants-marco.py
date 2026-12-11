"""Cargo trousers: thighs and shins seated, full legs standing, a patch pocket on each thigh.

Wrapped from the trousers of `person()` (Marco's `k-cargo` pants with the `cargo` pockets). Same
boxes as `pants-plain` plus the two side pockets in `accent`; no waistband, because Marco's tee
hangs to the hip line. Channel `main` is the cloth, `accent` the pockets.
"""

from lib.legacy_tess import fixed_diagonal
from lib.mesh import rbx

META = dict(
    id='cargo-pants-marco', name='Cargo trousers', category='bottom',
    tags=['trousers', 'cargo', 'pockets'],
    author='room310', licence='CC0-1.0', legacy=True, layer=1, patterns=['plain'],
    channels={
        'main': dict(label='Cloth', default='#6e6a62', family='cloth'),
        'accent': dict(label='Pockets', default='#5b5852', family='cloth'),
    },
)


def build(ctx):
    main, accent = ctx.channel('main'), ctx.channel('accent')
    legs = ctx.part('legs')
    M = ctx.M_root
    td, s, t0 = ctx.td, ctx.s, ctx.t0
    for sx in (-1, 1):
        xa, xb = ctx.leg_x(sx)
        if ctx.seated:
            rbx(legs, 'thigh%d' % sx, M, (xa, -td / 2, 40), (xb, td / 2 + 23 * s, 50), main, r=1.5, seg=1)
            rbx(legs, 'shin%d' % sx, M, (xa + 0.3, td / 2 + 13 * s, 10), (xb - 0.3, td / 2 + 22 * s, 42),
                main, r=1.5, seg=1)
            legs.box('pocket%d' % sx,
                     (min(xa, xb) - 0.8 if sx < 0 else max(xa, xb) - 0.2, 4, 41),
                     (min(xa, xb) + 0.2 if sx < 0 else max(xa, xb) + 0.8, 16, 48), accent, M=M)
        else:
            rbx(legs, 'leg%d' % sx, M, (xa, -td / 2 + 1.5, 7), (xb, td / 2 - 1.5, t0 + 2), main, r=1.5, seg=1)
            xo = min(xa, xb) - 0.9 if sx < 0 else max(xa, xb) - 0.1
            legs.box('pocket%d' % sx, (xo, -4, t0 * 0.45), (xo + 1, 4, t0 * 0.7), accent, M=M)
    fixed_diagonal(ctx)
