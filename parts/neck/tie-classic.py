"""Classic long tie: a knot under the collar and a blade down the chest.

Sits 2.4 cm in front of the torso block, outside every jacket band, like the scarf and the chain,
so it shows over the shirt and over the buttoned jacket. The blade reaches the waist; the knot is
one small block under the shirt collar. Channel `main` is the silk, `knot` the knot.
"""

META = dict(
    id='tie-classic', name='Classic tie', category='neck', tags=['tie', 'neck', 'formal'],
    author='room310', licence='CC0-1.0', layer=3, slot=['neck-a'],
    channels={
        'main': dict(label='Tie', default='#2d5fa8', family='cloth'),
        'knot': dict(label='Knot', default='#254f8d', family='cloth'),
    },
)


def build(ctx):
    t1, td = ctx.t1, ctx.td
    M = ctx.M_torso
    torso = ctx.part('torso')
    y0, y1 = td / 2 + 2.3, td / 2 + 2.8
    blade = [(-1.8, t1 - 2.2), (1.8, t1 - 2.2), (2.0, t1 - 25.0), (0.0, t1 - 29.2), (-2.0, t1 - 25.0)]
    torso.prism('blade', blade, y0, y1, ctx.channel('main'), M=M)
    knot = [(-1.6, t1 - 2.8), (1.6, t1 - 2.8), (1.3, t1 + 1.5), (-1.3, t1 + 1.5)]
    torso.prism('knot', knot, y0 - 0.15, y1 + 0.2, ctx.channel('knot'), M=M)
