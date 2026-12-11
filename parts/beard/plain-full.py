"""Full salt-and-pepper beard of medium length: one thin shell from sideburn to sideburn, no hanging tuft.

Wrapped from `beard_pontarelli` of the legacy export, body unchanged (owner's look, 2026-12-10).
The shell hugs the jaw, climbs higher over the cheeks and stands further proud than a stubble beard;
the chin keeps a little volume but no darker centre piece (it read as a braid). A full moustache sits
over the mouth, which stays open, darker at the mouth corners. Channels: `main` is the light grey,
`mid` the darker grey of the moustache and `dark` the lighter fleck grey.
"""

import math

from lib.hair import jaw_shell
from lib.legacy_tess import fixed_diagonal

META = dict(
    id='plain-full', name='Full plain beard', category='beard',
    tags=['beard', 'full', 'grey', 'salt-and-pepper', 'moustache'],
    author='room310', licence='CC0-1.0', legacy=True, layer=1,
    channels={
        'main': dict(label='Beard', default='#c2c0b9', family='hair'),
        'mid': dict(label='Moustache', default='#7c7a74', family='hair'),
        'dark': dict(label='Flecks', default='#a19e97', family='hair'),
    },
)


def build(ctx):
    hw, hd, h0, hh, shh = ctx.hw, ctx.hd, ctx.h0, ctx.hh, ctx.shh
    M = ctx.M_head
    p = ctx.part('head')
    c = ctx.channel('main')
    u = shh
    cham = 9.5 * shh

    def smooth(t, a0, a1):
        q = min(1.0, max(0.0, (t - a0) / (a1 - a0)))
        return q * q * (3.0 - 2.0 * q)

    def edge_z(a):
        t = abs(a)
        top = (0.250 + 0.150 * smooth(t, 13.0, 36.0)
               + 0.110 * smooth(t, 36.0, 56.0)
               + 0.200 * smooth(t, 56.0, 70.0))
        bottom = (0.004 + 0.060 * smooth(t, 30.0, 56.0)
                  + 0.300 * smooth(t, 56.0, 70.0))
        return h0 + hh * bottom, h0 + hh * top

    def thickness(a, row):
        t = abs(a)
        w = 1.50 - 0.45 * smooth(t, 10.0, 42.0) - 0.25 * smooth(t, 50.0, 66.0)
        w *= 1.0 - 1.4 * smooth(t, 68.0, 74.0)
        return w * (0.45, 0.95, 1.0, 0.90, 0.40)[row]

    jaw_shell('b', M, p, ctx.geo, c, cham, edge_z, thickness)

    def front_lump(name, x, z, r, sx, sy, sz, out=1.0, rot=0.0, col=c):
        ry = r * u * sy
        p.lump(name, (x, hd / 2 + out * u - ry, z), r * u, col, M=M,
               scale=(sx, sy, sz), rot=math.radians(rot))

    dark = ctx.channel('dark')
    # chin volume only: no hanging tuft and no darker centre piece
    front_lump('chin', 0.0, h0 + hh * 0.090, 4.6, 1.20, 0.62, 0.75, out=1.7)
    mid = ctx.channel('mid')
    # full moustache: two heavy lobes and a connector at each mouth corner
    for sx in (-1, 1):
        front_lump('stache%d' % sx, sx * hw * 0.115, h0 + hh * 0.372,
                   3.2, 1.10, 0.42, 0.32, out=1.4, rot=-6 * sx, col=mid)
        front_lump('stacorner%d' % sx, sx * hw * 0.155,
                   h0 + hh * 0.300, 2.6, 0.60, 0.42, 1.0, out=1.1, col=mid)
        front_lump('fleck%d' % sx, sx * hw * 0.20, h0 + hh * 0.130,
                   2.0, 0.60, 0.40, 0.90, out=1.2, col=dark)
    fixed_diagonal(ctx)
