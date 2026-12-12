"""Tied bandana: a close cloth skin over the skull with a rolled hem, a knot and two short tails.

Wrapped from `bandana_marco` and the knot/tails of `hair_marco` of the legacy export, body unchanged.
The surface follows the head's rounded box at a small constant gap, so the top stays as round as the
skull, swells over the hair at the back and ends in a rolled hem just above the brows at the front,
over the ear tops and low at the nape, where the knot sits. Channel `main` is the black cloth.
"""

import math

from lib.hair import rrect_azimuth
from lib.legacy_tess import fixed_diagonal
from lib.hairfit import BANDANA

META = dict(
    id='bandana-tied', name='Tied bandana', category='headband',
    tags=['bandana', 'band', 'tied', 'legacy'],
    author='room310', licence='CC0-1.0', legacy=True, layer=2, conflicts=BANDANA, hides=['hair-crown', 'hair-fringe'],
    channels={'main': dict(label='Cloth', default='#232327', family='cloth')},
)


def bandana(p, ctx, c):
    """The cloth cap over the skull; returns the hem height at the nape, where the knot goes."""
    hw, hd, h0, hh, h1, shh = ctx.hw, ctx.hd, ctx.h0, ctx.hh, ctx.h1, ctx.shh
    u = shh
    M = ctx.M_head
    n = 20
    r_head = 8.5 * u
    rb_head = 8.0 * u
    r_corner = 9.5 * u
    z_top = h1 + 2.4 * u
    taper = 2.2
    # |angle from the face| (deg) -> hem height as a fraction of the head:
    # just above the brows at the front, over the ear tops, low at the nape
    edge = [(0, 0.70), (22.5, 0.69), (45, 0.66), (67.5, 0.61),
            (90, 0.57), (112.5, 0.50), (135, 0.42), (157.5, 0.37),
            (180, 0.35)]

    def hemline(deg):
        for k in range(len(edge) - 1):
            a0, v0 = edge[k]
            a1, v1 = edge[k + 1]
            if deg <= a1:
                return h0 + hh * (v0 + (v1 - v0) * (deg - a0) / (a1 - a0))
        return h0 + hh * edge[-1][1]

    def gap(deg, z):
        """Thin cloth at the front and sides, swelling over the hair behind."""
        t = min(1.0, max(0.0, (deg - 80.0) / 80.0))
        back = 3.6 * t * t * (3.0 - 2.0 * t)
        # the swell fades out over the crown, so the top stays round; the
        # crown itself keeps a little more room so no corner of the faceted
        # head can poke through the cloth
        fade = min(1.0, max(0.0, (h1 - 4 * u - z) / (10 * u)))
        top = min(1.0, max(0.0, (z - (h1 - 10 * u)) / (10 * u)))
        return (1.2 + 0.8 * top + back * (0.35 + 0.65 * fade)) * u

    def section(z, deg, extra):
        ax, ay = hw / 2, hd / 2
        if z > h1 - r_head:
            q = min(1.0, (z - (h1 - r_head)) / r_head)
            inset = r_head * (1.0 - math.sqrt(max(0.0, 1.0 - q * q)))
            ax -= inset
            ay -= inset
        if z < h0 + rb_head:
            q = min(1.0, (h0 + rb_head - z) / rb_head)
            inset = rb_head * (1.0 - math.sqrt(max(0.0, 1.0 - q * q)))
            ax -= inset
            ay -= inset
        k = 1.0
        if z > h1:
            q = (z - h1) / (z_top - h1)
            k = (1.0 - q ** taper) ** (1.0 / taper)
        mm = gap(deg, z) + extra * u
        return (ax + mm) * k, (ay + mm) * k

    # rings: (height above the hem in head units or fraction to the top, extra gap)
    hem = [(0.0, 0.45), (1.5, 0.45), (1.9, 0.0)]
    upper = (0.10, 0.25, 0.42, 0.60, 0.76, 0.89, 0.97)
    verts, faces = [], []
    nr = len(hem) + len(upper)
    for j in range(n):
        th = 2 * math.pi * j / n
        phi = abs((math.degrees(th) - 90 + 180) % 360 - 180)
        z0 = hemline(phi)
        zs = [(z0 + dz * u, ex) for dz, ex in hem]
        zb = z0 + hem[-1][0] * u
        zs += [(zb + (z_top - zb) * f, 0.0) for f in upper]
        for z, ex in zs:
            ax, ay = section(z, phi, ex)
            # corners follow the head's own chamfer, offset by the gap, so
            # the cloth never cuts in at the four rounded edges
            rr = min(r_corner + gap(phi, z) + ex * u, 0.95 * min(ax, ay))
            cx, cy = rrect_azimuth(th, ax, ay, rr)
            verts.append((cx, cy, z))
    verts.append((0.0, 0.0, z_top))
    pole = len(verts) - 1
    for j in range(n):
        j1 = (j + 1) % n
        for i in range(nr - 1):
            faces.append((j * nr + i, j1 * nr + i, j1 * nr + i + 1, j * nr + i + 1))
        faces.append((j * nr + nr - 1, j1 * nr + nr - 1, pole))
    p.mesh('bandana', verts, faces, c, M=M)
    return hemline(180.0)


def build(ctx):
    hd, shh = ctx.hd, ctx.shh
    u = shh
    M = ctx.M_head
    p = ctx.part('head')
    c = ctx.channel('main')
    hem_back = bandana(p, ctx, c)
    kz = hem_back + 1.0 * u
    ky = -hd / 2 - 4.6 * u
    p.box('knot', (-2.2 * u, ky - 1.6 * u, kz - 1.8 * u),
          (2.2 * u, ky + 1.6 * u, kz + 1.8 * u),
          c, M=M, rv=1.3 * u, rt=1.2 * u, rb=1.2 * u, seg=1)
    fixed_diagonal(ctx)
