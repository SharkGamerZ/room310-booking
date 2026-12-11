"""A lanyard: two straps from the neck that meet at a clip and a small badge on the chest.

Straps and badge lie 2.4 cm in front of the torso block, so they show over a shirt and over an open
jacket. Channel `main` is the strap, `badge` the badge card.
"""

import math

from mathutils import Matrix

META = dict(
    id='lanyard', name='Lanyard with badge', category='neck', tags=['lanyard', 'badge', 'office'],
    author='room310', licence='CC0-1.0', layer=3, slot=['neck-b'],
    channels={'main': dict(label='Strap', default='#26272b', family='cloth'),
              'badge': dict(label='Badge', default='#f4f2ea', family='cloth')},
)


def build(ctx):
    t0, t1, td = ctx.t0, ctx.t1, ctx.td
    M = ctx.M_torso
    torso = ctx.part('torso')
    y = td / 2 + 2.4
    zb = t0 + (t1 - t0) * 0.50
    for sx in (-1, 1):
        x0, z0 = sx * 4.4, t1 - 0.5
        x1, z1 = sx * 0.9, zb + 3.2
        length = math.hypot(x1 - x0, z1 - z0)
        ang = math.atan2(x1 - x0, z1 - z0)
        Mseg = M @ Matrix.Translation(((x0 + x1) / 2, y, (z0 + z1) / 2)) @ Matrix.Rotation(ang, 4, 'Y')
        torso.box('strap%d' % sx, (-0.7, -0.35, -length / 2), (0.7, 0.35, length / 2), ctx.channel('main'), M=Mseg)
    torso.box('clip', (-1.1, y - 0.2, zb + 2.6), (1.1, y + 0.6, zb + 4.4), ctx.channel('main', 'd1'), M=M)
    torso.box('badge', (-2.6, y - 0.2, zb - 4.2), (2.6, y + 0.7, zb + 2.8), ctx.channel('badge'), M=M, rv=0.5, seg=1)
