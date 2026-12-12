"""Messenger bag: a flat satchel on one hip with a wide strap running diagonally across the chest and the back.

Standing, the strap crosses the body from the right shoulder to the left hip (2.6 cm out, over a jacket) and the bag
hangs at the left hip, flap and buckle to the front; seated, the bag stands on the floor by the chair like the
backpack (`seated: floor`, the `legs` node). Channel `main` is the bag and the strap, `flap` the flap, `buckle` the buckle.
"""

import math

from mathutils import Matrix

from lib.mesh import rbx

META = dict(
    id='fun-messenger', name='Messenger bag', category='bag', tags=['bag', 'messenger', 'crossbody', 'fun'],
    author='room310', licence='CC0-1.0', layer=4, seated='floor',
    channels={'main': dict(label='Bag', default='#3f8f6b', family='cloth'),
              'flap': dict(label='Flap', default='#f0c040', family='cloth'),
              'buckle': dict(label='Buckle', default='#d9d9d2', family='frame')},
)


def satchel(legs, M, main, flap, buckle, x, y, z0, w, d, h):
    """A flat bag `w` wide (x), `d` deep (y), `h` tall, with a flap over the top half and a buckle (facing +y)."""
    rbx(legs, 'bag', M, (x - w / 2, y - d / 2, z0), (x + w / 2, y + d / 2, z0 + h), main, r=2.0, seg=1)
    legs.box('flap', (x - w / 2 - 0.3, y - d / 2 - 0.3, z0 + h * 0.45), (x + w / 2 + 0.3, y + d / 2 + 0.7, z0 + h + 0.3), flap,
             M=M, rv=1.0, seg=1)
    legs.box('buckle', (x - w * 0.25, y + d / 2 + 0.6, z0 + h * 0.42), (x + w * 0.25, y + d / 2 + 1.2, z0 + h * 0.60), buckle, M=M)


def build(ctx):
    main, flap, buckle = ctx.channel('main'), ctx.channel('flap'), ctx.channel('buckle')
    legs = ctx.part('legs')
    M = ctx.M_root
    td, tw, t0, t1 = ctx.td, ctx.tw, ctx.t0, ctx.t1
    if ctx.seated:
        satchel(legs, M, main, flap, buckle, -36.0, 6.0, 0.0, 30.0, 11.0, 24.0)
        return
    # the bag at the left hip, hanging a little behind the arm
    bx, by, bz = -tw / 2 - 8.0, 2.0, t0 - 10.0
    rbx(legs, 'bag', M, (bx - 5.5, by - 12.0, bz), (bx + 5.5, by + 12.0, bz + 24.0), main, r=2.0, seg=1)
    legs.box('flap', (bx - 6.0, by - 12.4, bz + 11.0), (bx + 6.0, by + 12.6, bz + 24.4), flap, M=M, rv=1.0, seg=1)
    legs.box('buckle', (bx - 6.6, by + 4.0, bz + 12.0), (bx - 5.9, by + 8.0, bz + 20.0), buckle, M=M)
    # the strap: a wide band from the right shoulder, across the chest, to the bag; the same across the back
    for side, y in (('f', td / 2 + 2.6), ('b', -td / 2 - 2.6)):
        x0, z0 = 8.0, t1 + 0.2
        x1, z1 = bx + 2.0, bz + 24.0
        length = math.hypot(x1 - x0, z1 - z0)
        ang = math.atan2(x1 - x0, z1 - z0)
        Mseg = M @ Matrix.Translation(((x0 + x1) / 2, y, (z0 + z1) / 2)) @ Matrix.Rotation(ang, 4, 'Y')
        legs.box('strap-' + side, (-1.8, -0.5, -length / 2), (1.8, 0.5, length / 2), main, M=Mseg)
    legs.box('over', (6.4, -td / 2 - 2.6, t1 - 0.3), (9.6, td / 2 + 3.0, t1 + 1.1), main, M=M)
