"""Short boxed beard and moustache: a thin jaw shell, a low square chin and two slim moustache lobes.

Wrapped from `beard_taha` of the legacy export, body unchanged, with the legacy fixed diagonal. The
jaw shell is thin and close: it runs under the lower lip and round the chin, climbs to a cheek line
about halfway between the mouth corner and the eye, and rises in front of the ear as a low sideburn
that meets the faded sides of the hair. The cheeks above that line stay skin, and a slim moustache
joins the beard at the mouth corners. Channel `main` is the beard (the legacy `b-tah` material was a
cloth tone, so no two-tone strands); channel `stache` is the dark stripe the face painter puts under
the nose, since the legacy painter drew it in the hair colour and the T5 painter takes the beard's
hair-family channel. The part is tagged `moustache`, so the stripe is painted.
"""

import math

from lib.hair import jaw_shell
from lib.legacy_tess import fixed_diagonal

META = dict(
    id='boxed', name='Boxed beard', category='beard', tags=['beard', 'short', 'boxed', 'moustache'],
    author='room310', licence='CC0-1.0', legacy=True, layer=1,
    channels={
        'main': dict(label='Beard', default='#463427', family='cloth'),
        'stache': dict(label='Moustache stripe', default='#463427', family='hair'),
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
        # top: just under the lower lip, up to the mouth corners, a level cheek line, then the
        # sideburn in front of the ear
        top = (0.235 + 0.085 * smooth(t, 10.0, 24.0)
               + 0.020 * smooth(t, 30.0, 52.0)
               + 0.180 * smooth(t, 58.0, 70.0))
        # bottom: under the chin, rising along the jaw to the ear
        bottom = (0.020
                  + 0.060 * smooth(t, 30.0, 56.0)
                  + 0.300 * smooth(t, 56.0, 70.0))
        return h0 + hh * bottom, h0 + hh * top

    def thickness(a, row):
        # short all over: a little fuller on the chin, close on the cheeks
        t = abs(a)
        w = (0.75 - (0.75 - 0.45) * smooth(t, 10.0, 42.0))
        w *= 1.0 - 1.4 * smooth(t, 68.0, 74.0)
        return w * (0.45, 0.95, 1.0, 0.90, 0.40)[row]

    jaw_shell('boxed', M, p, ctx.geo, c, cham, edge_z, thickness)

    def front_lump(name, x, z, r, sx, sy, sz, out=1.0, rot=0.0):
        ry = r * u * sy
        p.lump(name, (x, hd / 2 + out * u - ry, z), r * u, c, M=M,
               scale=(sx, sy, sz), rot=math.radians(rot))

    # a low, square chin: just enough volume to box the beard
    front_lump('chin', 0.0, h0 + hh * 0.120, 3.4, 1.20, 0.45, 0.50, out=0.80)
    # moustache over the upper lip, joined to the beard at the mouth corners
    for sx in (-1, 1):
        front_lump('stache%d' % sx, sx * hw * 0.105, h0 + hh * 0.362,
                   2.8, 1.15, 0.32, 0.30, out=0.75, rot=-6 * sx)
        front_lump('stacorner%d' % sx, sx * hw * 0.150,
                   h0 + hh * 0.300, 2.0, 0.55, 0.34, 0.95, out=0.60)
    fixed_diagonal(ctx)
