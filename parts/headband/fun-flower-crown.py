"""Flower crown: a thin leafy ring round the forehead with big flowers, each with a bright centre.

The ring sits 4.4 cm off the skull above the brows (round 1212, W20: the hair stays under it; at 2.4 cm the back of the wreath sank into the hair), the flowers are 6.4 cm squares that
face out in six places round the head. Does not hide hair. Channel `leaf` is the ring, `bloom` and `bloom2` the
petals (alternating), `heart` the centres.
"""

import math

from lib.bands import rrect_band
from lib.hair import rrect_azimuth
from lib.hairfit import BAND

META = dict(
    id='fun-flower-crown', name='Flower crown', category='headband', tags=['flowers', 'crown', 'festival', 'fun'],
    author='room310', licence='CC0-1.0', layer=2, conflicts=BAND,
    channels={'leaf': dict(label='Leaves', default='#3f8a4a', family='cloth'),
              'bloom': dict(label='Flowers A', default='#f27aa8', family='cloth'),
              'bloom2': dict(label='Flowers B', default='#f6f0dc', family='cloth'),
              'heart': dict(label='Centres', default='#f2c230', family='cloth')},
)


def build(ctx):
    hw, hd, h1, shh = ctx.hw, ctx.hd, ctx.h1, ctx.shh
    M = ctx.M_head
    head = ctx.part('head')
    g = 4.4
    z0, z1 = h1 - 15.0, h1 - 11.0
    a, b, r = hw / 2 + g, hd / 2 + g, 9.5 * shh + g - 2.0
    rrect_band(head, 'ring', M, ctx.channel('leaf'), a, b, r, z0, z1, lip=0, n=16)
    zc = (z0 + z1) / 2
    for k, az in enumerate((55, 90, 125, 235, 270, 305)):
        th = math.radians(az)
        x, y = rrect_azimuth(th, a, b, r)
        c = ctx.channel('bloom' if k % 2 == 0 else 'bloom2')
        # a square flower facing out along the dominant axis of its place on the ring
        if abs(y) / b > abs(x) / a:
            sy = math.copysign(1, y)
            head.box('flower%d' % k, (x - 3.2, y - 0.8, zc - 3.2), (x + 3.2, y + 1.2, zc + 3.2), c, M=M)
            head.box('heart%d' % k, (x - 1.5, y + 0.8 if sy > 0 else y - 1.8, zc - 1.5), (x + 1.5, y + 1.8 if sy > 0 else y - 0.8, zc + 1.5), ctx.channel('heart'), M=M)
        else:
            sx = math.copysign(1, x)
            head.box('flower%d' % k, (x - 0.8, y - 3.2, zc - 3.2), (x + 1.2, y + 3.2, zc + 3.2), c, M=M)
            head.box('heart%d' % k, (x + 0.8 if sx > 0 else x - 1.8, y - 1.5, zc - 1.5), (x + 1.8 if sx > 0 else x - 0.8, y + 1.5, zc + 1.5), ctx.channel('heart'), M=M)
