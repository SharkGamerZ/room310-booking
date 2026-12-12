"""Big bow tie: two wide wings and a knot, sitting low on the chest so the chin does not hide it.

The wings are 9 cm flat triangles in a bright colour, the knot a small block in a second colour. 2.5 cm in front of
the torso block, over a shirt and under a jacket's lapels. Channel `main` is the wings, `knot` the knot.
"""

META = dict(
    id='fun-bow-tie', name='Big bow tie', category='neck', tags=['bow-tie', 'formal', 'fun'],
    author='room310', licence='CC0-1.0', layer=3, slot=['neck-a'],
    channels={'main': dict(label='Wings', default='#d62f4d', family='cloth'),
              'knot': dict(label='Knot', default='#8f1d33', family='cloth')},
)


def build(ctx):
    t1, td = ctx.t1, ctx.td
    M = ctx.M_torso
    torso = ctx.part('torso')
    y = td / 2 + 2.4
    zc = t1 - 6.2
    for sx in (-1, 1):
        wing = [(sx * 1.2, zc), (sx * 10.0, zc + 5.4), (sx * 10.0, zc - 5.4)]
        torso.prism('wing%d' % sx, wing, y - 0.4, y + 0.8, ctx.channel('main'), M=M)
    torso.box('knot', (-2.0, y - 0.4, zc - 2.6), (2.0, y + 1.3, zc + 2.6), ctx.channel('knot'), M=M, rv=0.6, seg=1)
