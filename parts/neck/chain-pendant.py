"""A thin chain from both sides of the neck to a round pendant on the chest.

The chain lies 2.4 cm in front of the torso block, outside every jacket band, so it shows over
a shirt and over an open jacket. Channel `metal` is the chain, `stone` the pendant face.
"""

import math

from mathutils import Matrix

META = dict(
    id='chain-pendant', name='Chain with pendant', category='neck', tags=['necklace', 'chain', 'jewellery'],
    author='room310', licence='CC0-1.0', layer=3, slot=['neck-b'],
    channels={'metal': dict(label='Chain', default='#e6c65a', family='frame'),
              'stone': dict(label='Pendant', default='#3d7a8a', family='frame')},
)


def build(ctx):
    t1, td = ctx.t1, ctx.td
    M = ctx.M_torso
    torso = ctx.part('torso')
    y = td / 2 + 2.4
    zb = t1 - 13.0
    for sx in (-1, 1):
        x0, z0 = sx * 4.6, t1 - 0.4
        x1, z1 = sx * 0.5, zb + 1.2
        length = math.hypot(x1 - x0, z1 - z0)
        ang = math.atan2(x1 - x0, z1 - z0)
        Mseg = M @ Matrix.Translation(((x0 + x1) / 2, y, (z0 + z1) / 2)) @ Matrix.Rotation(ang, 4, 'Y')
        torso.box('chain%d' % sx, (-0.35, -0.3, -length / 2), (0.35, 0.3, length / 2), ctx.channel('metal'), M=Mseg)
    torso.box('bail', (-0.6, y - 0.2, zb + 0.6), (0.6, y + 0.5, zb + 1.8), ctx.channel('metal'), M=M)
    torso.box('pendant', (-1.7, y - 0.2, zb - 3.2), (1.7, y + 0.8, zb + 0.6), ctx.channel('stone'), M=M, rv=0.6, seg=1)
