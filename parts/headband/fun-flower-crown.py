"""Flower crown: a thin leafy ring round the forehead with big flowers, each with a bright centre.

The ring sits 2 cm off the skull over the brows and 3.6 cm at the back, where the hair swells (round 1212, W21: a constant 4.4 cm
floated off a bald or buzzed head; deep hair still covers the leaves at the back, the flowers stay), the flowers are 6.4 cm squares that
face out in six places round the head. Does not hide hair. Channel `leaf` is the ring, `bloom` and `bloom2` the
petals (alternating), `heart` the centres.
"""

import math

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


# gap of the ring from the skull by |angle from the face| (deg): close over the brow and the temples, a little
# more behind the ears, where the hair swells (a constant 4.4 floated off a bald or buzzed head)
GAP = [(0, 2.0), (60, 2.3), (90, 2.7), (135, 3.3), (180, 3.6)]


def gap_at(deg):
    for k in range(len(GAP) - 1):
        a0, g0 = GAP[k]
        a1, g1 = GAP[k + 1]
        if deg <= a1:
            return g0 + (g1 - g0) * (deg - a0) / (a1 - a0)
    return GAP[-1][1]


def build(ctx):
    hw, hd, h1, shh = ctx.hw, ctx.hd, ctx.h1, ctx.shh
    M = ctx.M_head
    head = ctx.part('head')
    z0, z1 = h1 - 15.0, h1 - 11.0
    zc = (z0 + z1) / 2
    rows = [(z0, 0.0), (z1, 0.0)]

    def shape(az):
        """(a, b, r) of the ring outline at azimuth `az` (rad, 0 = +x, pi/2 = the face)."""
        g = gap_at(abs((math.degrees(az) - 90 + 180) % 360 - 180))
        return hw / 2 + g, hd / 2 + g, 9.5 * shh + g - 2.0

    n = 16
    verts, faces = [], []
    for j in range(n):
        az = 2 * math.pi * j / n
        a, b, r = shape(az)
        for z, _ in rows:
            x, y = rrect_azimuth(az, a, b, r)
            verts.append((x, y, z))
    m = len(rows)
    for j in range(n):
        j1 = (j + 1) % n
        for i in range(m - 1):
            faces.append((j * m + i, j1 * m + i, j1 * m + i + 1, j * m + i + 1))
    head.mesh('ring', verts, faces, ctx.channel('leaf'), M=M)
    for k, az in enumerate((55, 90, 125, 235, 270, 305)):
        th = math.radians(az)
        a, b, r = shape(th)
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
