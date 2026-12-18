"""Plain straight pants: thighs and shins seated, full legs standing, no hem band.

Wrapped from the legacy trousers of `person()` (Lorenzo's `l-pants`; Elia's and Francesco's are the same code
in other colours): thighs on the cushion and shins to the shoes seated, one leg from the hem to the hip
standing, rounded boxes, nothing else. The `bottom` part owns the legs: nothing else draws them. Channel
`main` is the cloth. `jeans-straight` is the same trousers with a lighter turned-up hem.
"""

from lib.mesh import rbx
from lib.legacy_tess import fixed_diagonal

META = dict(
    id='pants-plain', name='Plain pants', category='bottom', tags=['pants', 'trousers', 'plain'],
    author='room310', licence='CC0-1.0', legacy=True, layer=1, patterns=['plain'],
    channels={'main': dict(label='Cloth', default='#c7c3b4', family='cloth')},
)


def build(ctx):
    main = ctx.channel('main')
    legs = ctx.part('legs')
    M = ctx.M_root
    td, s, t0 = ctx.td, ctx.s, ctx.t0
    for sx in (-1, 1):
        xa, xb = ctx.leg_x(sx)
        if ctx.seated:
            rbx(legs, 'thigh%d' % sx, M, (xa, -td / 2, 40), (xb, td / 2 + 23 * s, 50), main, r=1.5, seg=1)
            rbx(legs, 'shin%d' % sx, M, (xa + 0.3, td / 2 + 13 * s, 10), (xb - 0.3, td / 2 + 22 * s, 42), main,
                r=1.5, seg=1)
        else:
            rbx(legs, 'leg%d' % sx, M, (xa, -td / 2 + 1.5, 7), (xb, td / 2 - 1.5, t0 + 2), main, r=1.5, seg=1)
    fixed_diagonal(ctx)
