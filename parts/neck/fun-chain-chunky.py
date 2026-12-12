"""Chunky gold chain with a big medallion: two fat links down from the neck and a square pendant the size of a palm.

2.5 cm in front of the torso block, over a shirt and under a jacket's lapels. The links are 1.8 cm thick (a normal chain is
0.7), the medallion 8 cm with a coloured stone, so it glints from the room camera. Channel `metal` is the gold, `stone`
the stone in the medallion.
"""

import math

from mathutils import Matrix

META = dict(
    id='fun-chain-chunky', name='Chunky chain', category='neck', tags=['necklace', 'chain', 'jewellery', 'fun'],
    author='room310', licence='CC0-1.0', layer=3, slot=['neck-b'],
    channels={'metal': dict(label='Gold', default='#e8b930', family='frame'),
              'stone': dict(label='Stone', default='#2fb3d6', family='frame')},
)


def build(ctx):
    t1, td = ctx.t1, ctx.td
    M = ctx.M_torso
    torso = ctx.part('torso')
    y = td / 2 + 2.5
    zb = t1 - 13.0
    for sx in (-1, 1):
        x0, z0 = sx * 5.6, t1 - 2.6
        x1, z1 = sx * 0.8, zb + 3.6
        length = math.hypot(x1 - x0, z1 - z0)
        ang = math.atan2(x1 - x0, z1 - z0)
        Mseg = M @ Matrix.Translation(((x0 + x1) / 2, y, (z0 + z1) / 2)) @ Matrix.Rotation(ang, 4, 'Y')
        torso.box('chain%d' % sx, (-0.9, -0.9, -length / 2), (0.9, 0.9, length / 2), ctx.channel('metal'), M=Mseg)
    torso.box('medal', (-4.0, y - 0.3, zb - 4.0), (4.0, y + 0.9, zb + 4.0), ctx.channel('metal'), M=M, rv=1.2, seg=1)
    torso.box('stone', (-2.4, y + 0.8, zb - 2.4), (2.4, y + 1.5, zb + 2.4), ctx.channel('stone'), M=M, rv=0.6, seg=1)
