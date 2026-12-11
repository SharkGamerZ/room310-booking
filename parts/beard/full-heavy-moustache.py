"""Short full beard under a heavy moustache.

Wrapped from `beard_andrea` of the legacy export, body unchanged. One thin continuous shell follows the lower
head from ear to ear at an even, close thickness, so the beard reads short: its upper edge runs just under the
painted mouth, rises past the mouth corners and climbs over the cheeks to the sideburns, its lower edge sits
just under the chin and rises along the jaw. The shell is solid, in a softened tone (`shell`) with a slightly
darker jawline edge (`jaw`); its top row skips a few cheek cells, so the edge is ragged by one art pixel. The
moustache is the heavy part: two thick lobes in the plain hair colour (`main`) over the upper lip, and two
corner lobes in the shell tone that droop into the shell. Channels are all hair family: `main` is the lobes
(and normally the hair), `shell` about 82 % of that over skin, `jaw` the edge.
"""

import math

from lib.hair import rrect_azimuth
from lib.legacy_tess import fixed_diagonal

META = dict(
    id='full-heavy-moustache', name='Full beard, heavy moustache', category='beard',
    tags=['beard', 'short', 'full', 'moustache'],
    author='room310', licence='CC0-1.0', legacy=True, layer=1,
    channels={
        'main': dict(label='Moustache', default='#241a14', family='hair'),
        'shell': dict(label='Beard', default='#453428', family='hair'),
        'jaw': dict(label='Jawline edge', default='#2f221b', family='hair'),
    },
)


def build(ctx):
    hw, hd, h0, hh, shh = ctx.hw, ctx.hd, ctx.h0, ctx.hh, ctx.shh
    geo = ctx.geo
    M = ctx.M_head
    p = ctx.part('head')
    c, shell, jaw = ctx.channel('main'), ctx.channel('shell'), ctx.channel('jaw')
    cham = 9.5 * shh
    u = shh

    def section(z):
        ax, ay = hw / 2, hd / 2
        if z > geo['h1'] - 8.5 * u:
            q = min(1.0, (z - (geo['h1'] - 8.5 * u)) / (8.5 * u))
            inset = 8.5 * u * (1.0 - math.sqrt(max(0.0, 1.0 - q * q)))
            ax -= inset
            ay -= inset
        # a softer version of the head's bottom rounding: the beard follows
        # the jaw and curls back under the chin, never a flat shelf
        if z < h0 + 8.0 * u:
            q = min(1.0, (h0 + 8.0 * u - z) / (8.0 * u))
            inset = 0.55 * 8.0 * u * (1.0 - math.sqrt(max(0.0, 1.0 - q * q)))
            ax -= inset
            ay -= inset
        return ax, ay

    def smooth(q):
        q = min(1.0, max(0.0, q))
        return q * q * (3.0 - 2.0 * q)

    def edge_z(a):
        t = abs(a)
        # just under the mouth in front; from the mouth corners it climbs
        # smoothly over the cheeks towards the cheekbones and the hair
        top = 0.252 + 0.025 * (smooth((t - 12.0) / 52.0) ** 0.62)
        # in front of the ears it climbs on as a short sideburn that meets
        # the hair, so beard and hair frame the face as one ring
        top += 0.050 * smooth((t - 48.0) / 20.0)
        # just under the chin, rising along the jaw towards the ears
        bottom = -0.030 + 0.110 * smooth((t - 30.0) / 48.0)
        return h0 + hh * bottom, h0 + hh * top

    def thickness(a, row):
        t = abs(a)
        # even all round, a little thinner on the sideburns
        w = 1.0 - 0.40 * smooth((t - 44.0) / 20.0)
        # short and even: rounded top lip and a bottom lip that curls back under the chin
        return 0.30 * w * (0.35, 0.90, 1.0, 0.95, 0.60)[row]

    def point(a, t, off):
        zb, zt = edge_z(a)
        z = zb + (zt - zb) * t
        ax, ay = section(z)
        # the head's own corner radius: a rounder section would sink the thin
        # shell into the head's chamfered corners and let skin streak through
        rr = min(cham, 0.95 * min(ax, ay))
        th = math.radians(90.0 + a)
        cx, cy = rrect_azimuth(th, ax, ay, rr)
        co, si = math.cos(th), math.sin(th)
        x = cx + off * u * co
        # at most a short beard's depth wider than the head; a flat clamp
        # onto the head's side would z-fight with the skin
        lim = ax + 0.60 * u
        if abs(x) > lim:
            x = lim if x > 0 else -lim
        return (x, cy + off * u * si, z)

    # from ear to ear, ending just in front of the ears
    n = 20
    azs = [-68.0 + 136.0 * i / n for i in range(n + 1)]
    rows = (0.0, 0.25, 0.5, 0.75, 1.0)
    nr = len(rows)
    verts = []
    for layer in (0, 1):
        for a in azs:
            for r in range(nr):
                off = thickness(a, r) if layer == 0 else -0.35
                verts.append(point(a, rows[r], off))

    def ix(layer, i, r):
        return layer * (n + 1) * nr + i * nr + r

    faces_s, faces_j = [], []
    for i in range(n):
        mid_angle = 0.5 * (azs[i] + azs[i + 1])
        for r in range(nr - 1):
            # the topmost row skips a few cheek cells: a ragged 1-pixel edge
            if r == nr - 2 and abs(mid_angle) > 24.0 and i % 4 == 1:
                continue
            target = faces_j if r == 0 else faces_s
            target.append((ix(0, i, r), ix(0, i + 1, r), ix(0, i + 1, r + 1), ix(0, i, r + 1)))
            target.append((ix(1, i + 1, r), ix(1, i, r), ix(1, i, r + 1), ix(1, i + 1, r + 1)))
        top = nr - 1
        faces_s.append((ix(0, i, top), ix(1, i, top), ix(1, i + 1, top), ix(0, i + 1, top)))
        faces_j.append((ix(0, i, 0), ix(0, i + 1, 0), ix(1, i + 1, 0), ix(1, i, 0)))
    for i, flip in ((0, False), (n, True)):
        for r in range(nr - 1):
            quad = (ix(0, i, r), ix(1, i, r), ix(1, i, r + 1), ix(0, i, r + 1))
            (faces_j if r == 0 else faces_s).append(quad[::-1] if flip else quad)

    def sub_mesh(name, fs, group):
        used = sorted({v for f in fs for v in f})
        index = {old: new for new, old in enumerate(used)}
        p.mesh(name, [verts[v] for v in used], [tuple(index[v] for v in f) for f in fs], group, M=M)

    sub_mesh('beard', faces_s, shell)
    sub_mesh('beardj', faces_j, jaw)

    def front_lump(name, x, z, r, sx, sy, sz, out=1.0, rot=0.0, g=c):
        ry = r * u * sy
        p.lump(name, (x, hd / 2 + out * u - ry, z), r * u, g, M=M, scale=(sx, sy, sz), rot=math.radians(rot))

    # heavy moustache: two thick lobes over the upper lip that meet under the nose, drooping at the
    # mouth corners into the shell. The lobes take the plain hair colour, the corners the beard's tone.
    for sx in (-1, 1):
        front_lump('stache%d' % sx, sx * hw * 0.135, h0 + hh * 0.352, 3.9, 1.22, 0.48, 0.52, out=2.0,
                   rot=-8 * sx, g=c)
        front_lump('stacorner%d' % sx, sx * hw * 0.235, h0 + hh * 0.300, 3.0, 0.70, 0.46, 0.70, out=1.6,
                   g=shell)
    fixed_diagonal(ctx)
