"""Pocket square: a white folded corner peeking out of the jacket's breast pocket.

Sits 2.2 cm in front of the torso block, on the jacket's left chest (the side of the round pin),
outside the jacket band. One triangle with a small fold in front. Channel `main` is the cloth.
"""

META = dict(
    id='pocket-square', name='Pocket square', category='pin', tags=['pocket', 'square', 'formal'],
    author='room310', licence='CC0-1.0', layer=3,
    channels={'main': dict(label='Cloth', default='#f4f1ea', family='cloth')},
)


def build(ctx):
    t1, td = ctx.t1, ctx.td
    M = ctx.M_torso
    torso = ctx.part('torso')
    main = ctx.channel('main')
    y = td / 2 + 2.3
    x0, x1 = 6.8, 10.4
    z0, z1 = t1 - 14.8, t1 - 11.2
    torso.prism('square', [(x0, z0), (x1, z0), (x0 + (x1 - x0) / 2.0, z1)], y, y + 0.35, main, M=M)
    torso.prism('fold', [(x0 + 0.4, z0), (x0 + 2.2, z0), (x0 + 1.3, z1 - 0.55)], y + 0.3, y + 0.5, main, M=M)
