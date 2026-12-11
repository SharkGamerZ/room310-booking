"""Dark trainers with a pale sole and one white side stripe: a rounded shoe block on a flat sole, one pair.

Wrapped from the legacy `person()` shoe code (Andrea's shoes), seated and standing: the same block as
`sneakers-low`, plus a thin white stripe proud of the outer face of each shoe. Channel `main` is the upper,
`sole` the sole, `stripe` the stripe.
"""

from lib.legacy_tess import fixed_diagonal
from lib.mesh import rbx

META = dict(
    id='trainers-stripe', name='Striped trainers', category='shoes', tags=['trainers', 'sneakers', 'casual'],
    author='room310', licence='CC0-1.0', legacy=True, layer=1,
    channels={
        'main': dict(label='Upper', default='#202023', family='cloth'),
        'sole': dict(label='Sole', default='#dcd6c3', family='cloth'),
        'stripe': dict(label='Stripe', default='#e0e0d8', family='cloth'),
    },
)


def build(ctx):
    shoe, sole, stripe = ctx.channel('main'), ctx.channel('sole'), ctx.channel('stripe')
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
            y0, y1, z0, z1 = td / 2 + 14 * s, td / 2 + 23 * s, 3.4, 4.9
        else:
            rbx(legs, 'shoe%d' % sx, M, (xa - 0.6, -td / 2 + 0.5, 1.2), (xb + 0.6, td / 2 + 7 * s, 8),
                shoe, r=2.5, rt=2.5, seg=1)
            legs.box('sole%d' % sx, (xa - 0.6, -td / 2 + 0.5, 0), (xb + 0.6, td / 2 + 7 * s, 1.4),
                     sole, M=M)
            y0, y1, z0, z1 = -td / 2 + 4, td / 2 - 2, 2.4, 3.9
        # one white side stripe, proud of the outer face of the shoe
        xo = (max(xa, xb) + 0.5) if sx > 0 else (min(xa, xb) - 0.5)
        x0, x1 = sorted((xo - 0.1, xo + 0.45)) if sx > 0 else sorted((xo - 0.45, xo + 0.1))
        legs.box('stripe%d' % sx, (x0, y0, z0), (x1, y1, z1), stripe, M=M)
    fixed_diagonal(ctx)
