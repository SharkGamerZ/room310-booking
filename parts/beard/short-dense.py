"""Short dense beard and a slim moustache, a rounded chin: Saverio's trimmed dark beard.

Wrapped from `beard_saverio` of the legacy export, body unchanged. One thin rounded shell hugs the jaw from
sideburn to sideburn and follows the head's rounded bottom bevel, so from the front the beard outline is the jaw and
chin, never a rectangle. Its top edge sits under the mouth in front, climbs gently over the cheeks and rises in
front of the ears as a narrow sideburn up to the hairline; the bottom edge wraps just under the chin and climbs
along the jaw. It is fuller on the chin and thin on the cheeks. A small chin volume, a slim moustache of two lobes
and two connectors at the mouth corners finish it; the mouth stays open. The moustache tag makes the face painter
draw the stripe under the nose in the beard colour. Channel `main` is the beard, a hair colour.
"""

import math

from lib.hair import jaw_shell
from lib.legacy_tess import fixed_diagonal

META = dict(
    id='short-dense', name='Short dense beard', category='beard',
    tags=['beard', 'short', 'dense', 'moustache'],
    author='room310', licence='CC0-1.0', legacy=True, layer=1,
    channels={'main': dict(label='Beard', default='#4a392c', family='hair')},
)


def build(ctx):
    hw, hd, h0, hh, shh = ctx.hw, ctx.hd, ctx.h0, ctx.hh, ctx.shh
    geo = ctx.geo
    M = ctx.M_head
    p = ctx.part('head')
    c = ctx.channel('main')
    cham = 9.5 * shh
    u = shh

    def smooth(t, a0, a1):
        q = min(1.0, max(0.0, (t - a0) / (a1 - a0)))
        return q * q * (3.0 - 2.0 * q)

    def edge_z(a):
        t = abs(a)
        # top: under the mouth in front, a gentle climb over the cheeks, then a steeper rise in front of the
        # ear into the sideburn
        top = (0.245 + 0.085 * smooth(t, 13.0, 36.0) + 0.090 * smooth(t, 36.0, 56.0)
               + 0.250 * smooth(t, 56.0, 70.0))
        # bottom: just under the chin, rising along the jaw to the ear
        bottom = 0.012 + 0.060 * smooth(t, 30.0, 56.0) + 0.300 * smooth(t, 56.0, 70.0)
        return h0 + hh * bottom, h0 + hh * top

    def thickness(a, row):
        # fuller on the chin, thin over the cheeks and the sideburns, and tucked into the head at both ends
        t = abs(a)
        w = 1.05 - 0.45 * smooth(t, 10.0, 42.0) - 0.20 * smooth(t, 50.0, 66.0)
        w *= 1.0 - 1.4 * smooth(t, 68.0, 74.0)
        # rounded top and bottom lips: the shell never ends as a slab
        return w * (0.45, 0.95, 1.0, 0.90, 0.40)[row]

    jaw_shell('beard', M, p, geo, c, cham, edge_z, thickness)

    def front_lump(name, x, z, r, sx, sy, sz, out=1.0, rot=0.0):
        ry = r * u * sy
        p.lump(name, (x, hd / 2 + out * u - ry, z), r * u, c, M=M, scale=(sx, sy, sz), rot=math.radians(rot))

    # a small rounded chin, inside the head width
    front_lump('chin', 0.0, h0 + hh * 0.110, 3.6, 1.15, 0.50, 0.62, out=1.25)
    # moustache: two slim lobes over the upper lip and a connector at each mouth corner that joins it to the
    # chin beard
    for sx in (-1, 1):
        front_lump('stache%d' % sx, sx * hw * 0.115, h0 + hh * 0.368, 2.8, 1.05, 0.34, 0.15, out=0.95,
                   rot=-6 * sx)
        front_lump('stacorner%d' % sx, sx * hw * 0.150, h0 + hh * 0.300, 2.2, 0.55, 0.36, 0.95, out=0.85)
    fixed_diagonal(ctx)
