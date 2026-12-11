"""Short neat crop with a skin fade on the sides and the back.

Wrapped from `hair_taha_current` of the legacy export (Taha's hair), body unchanged, with the legacy
fixed diagonal. A close cap follows the rounded head at a small gap, a little fuller on top towards
the front, with a squared hairline over the forehead and the temples. Below it the sides and the back
are a skin fade in two even closer bands from the ear tops and the nape up under the hair. Channel
`main` is the hair, `fade` the upper fade band, `fade-dark` the lower one (the legacy `t-fade-d`, a
separate palette tone, not a derived step). The cap and the crown lumps are the `hair-crown` sub-mesh
a cap or a beanie hides.

`hair/short-crop` is the T2 demo of the same builder without the fixed diagonal and with the lower
fade band a derived step; this is the exact migration part, so Taha keeps his two fade tones.
"""

import math

from lib.hair import rrect_azimuth
from lib.legacy_tess import fixed_diagonal

META = dict(
    id='crop-fade', name='Short crop with fade', category='hair', tags=['short', 'crop', 'fade'],
    author='room310', licence='CC0-1.0', legacy=True, layer=1,
    channels={
        'main': dict(label='Hair', default='#221c1e', family='hair'),
        'fade': dict(label='Upper fade', default='#8e684e', family='cloth'),
        'fade-dark': dict(label='Lower fade', default='#584238', family='cloth'),
    },
)

PARAMS = dict(
    top=1.6, gap_edge=0.35, gap_top=0.85, lift=0.55, fade_split=0.45,
    cap_edge=[(0, 0.860), (35, 0.860), (46, 0.845), (54, 0.760),
              (64, 0.700), (90, 0.680), (135, 0.660), (180, 0.640)],
    fade_from=56.0,
    fade_edge=[(56, 0.740), (64, 0.560), (70, 0.530), (84, 0.520),
               (100, 0.440), (125, 0.300), (150, 0.210), (180, 0.180)],
    lumps=[(-0.18, 0.30, 0.10, 3.0, 1.30, 0.90, 0.32, 12),
           (0.14, 0.32, 0.15, 3.0, 1.30, 0.90, 0.32, -8),
           (-0.02, 0.14, 0.45, 3.2, 1.30, 1.00, 0.30, 4)])


def build(ctx):
    hw, hd, h0, hh, h1, shh = ctx.hw, ctx.hd, ctx.h0, ctx.hh, ctx.h1, ctx.shh
    M = ctx.M_head
    head = ctx.part('head')
    crown = ctx.part('head', tag='hair-crown')
    c = ctx.channel('main')
    u = shh
    r_head, rb_head, r_corner = 8.5 * u, 8.0 * u, 9.5 * u
    z_top = h1 + PARAMS['top'] * u

    def smooth(t, a0, a1):
        q = min(1.0, max(0.0, (t - a0) / (a1 - a0)))
        return q * q * (3.0 - 2.0 * q)

    def table(edge, deg):
        for k in range(len(edge) - 1):
            a0, v0 = edge[k]
            a1, v1 = edge[k + 1]
            if deg <= a1:
                return h0 + hh * (v0 + (v1 - v0) * (deg - a0) / (a1 - a0))
        return h0 + hh * edge[-1][1]

    # |angle from the face| -> hairline height (fraction of the head): level over the forehead, a
    # squared corner at the temple, then the top of the fade round the sides and the back
    cap_edge = PARAMS['cap_edge']
    fade_edge = PARAMS['fade_edge']

    def section(z, gap, z_cap):
        ax, ay, inset = hw / 2, hd / 2, 0.0
        if z > h1 - r_head:
            q = min(1.0, (z - (h1 - r_head)) / r_head)
            inset = r_head * (1.0 - math.sqrt(max(0.0, 1.0 - q * q)))
        if z < h0 + rb_head:
            q = min(1.0, (h0 + rb_head - z) / rb_head)
            inset = rb_head * (1.0 - math.sqrt(max(0.0, 1.0 - q * q)))
        ax -= inset
        ay -= inset
        k = 1.0
        if z > h1:
            q = min(1.0, (z - h1) / (z_cap - h1))
            k = (1.0 - q ** 2.0) ** 0.5
        return (ax + gap) * k, (ay + gap) * k, inset

    def gap(deg, z):
        # close at the edge, a little fuller on the crown, and a gentle lift over the front of the top
        top = smooth(z, h1 - 12 * u, h1 - 1 * u)
        front = 1.0 - smooth(deg, 30.0, 75.0)
        return (PARAMS['gap_edge']
                + (PARAMS['gap_top'] - PARAMS['gap_edge']) * top
                + PARAMS['lift'] * front * top) * u

    def ring_point(th, deg, z, g, z_cap):
        ax, ay, inset = section(z, g, z_cap)
        # the head's corners tighten over its top bevel: a squarer corner here keeps the shell
        # outside them, so no skin pokes through
        rr = min(max(r_corner - inset, 1.0 * u) + g, 0.95 * min(ax, ay))
        return rrect_azimuth(th, ax, ay, rr)

    # the hair cap, closed over the crown
    n = 24
    fr = (0.0, 0.10, 0.22, 0.36, 0.50, 0.63, 0.74, 0.83, 0.90, 0.95, 0.985)
    verts, faces = [], []
    nr = len(fr)
    for j in range(n):
        th = 2 * math.pi * j / n
        deg = abs((math.degrees(th) - 90 + 180) % 360 - 180)
        z0 = table(cap_edge, deg)
        for f in fr:
            z = z0 + (z_top - z0) * f
            cx, cy = ring_point(th, deg, z, gap(deg, z), z_top)
            verts.append((cx, cy, z))
    verts.append((0.0, 0.0, z_top))
    pole = len(verts) - 1
    for j in range(n):
        j1 = (j + 1) % n
        for i in range(nr - 1):
            faces.append((j * nr + i, j1 * nr + i, j1 * nr + i + 1, j * nr + i + 1))
        faces.append((j * nr + nr - 1, j1 * nr + nr - 1, pole))
    crown.mesh('hcap', verts, faces, c, M=M)

    # the fade: an open band round the sides and the back, tucked under the cap's edge, in two tones:
    # the darker upper half, close to the hair colour, then the lighter lower half that blends into
    # the skin at the nape
    d0 = PARAMS['fade_from']
    na = 20
    split = PARAMS['fade_split']
    for band, (r0, r1, grp, g) in enumerate(((0.0, split, ctx.channel('fade'), 0.18),
                                             (split, 1.0, ctx.channel('fade-dark'), 0.24))):
        rows = (r0, (r0 + r1) / 2, r1)
        verts, faces = [], []
        for k in range(na + 1):
            deg_s = d0 + (360.0 - 2 * d0) * k / na
            th = math.radians(90.0 + deg_s)
            deg = abs((deg_s + 180) % 360 - 180)
            zb = table(fade_edge, deg)
            zt = table(cap_edge, deg) + 1.6 * u
            for r in rows:
                z = zb + (zt - zb) * r
                cx, cy = ring_point(th, deg, z, g * u, z_top)
                verts.append((cx, cy, z))
        m = len(rows)
        for k in range(na):
            for r in range(m - 1):
                faces.append((k * m + r, (k + 1) * m + r, (k + 1) * m + r + 1, k * m + r + 1))
        head.mesh('hfade%d' % band, verts, faces, grp, M=M)

    # a little texture on the top, towards the front: low soft lumps that lie on the cap, brushed
    # slightly up and back
    for i, (fx, fy, dz, r, scx, scy, scz, rot) in enumerate(PARAMS['lumps']):
        crown.lump('crown%d' % i, (hw * fx, hd * fy, h1 + dz * u), r * u, c, M=M,
                   scale=(scx, scy, scz), rot=math.radians(rot))
    fixed_diagonal(ctx)
