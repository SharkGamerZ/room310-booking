"""Closed bands round the head or the torso (SDK helper for parts, runs in Blender).

A band is a thin wall that follows a rounded rectangle (the way the head box and the torso box
are rounded), with a small lip at the top and bottom edge so it reads as cloth or metal with a
thickness and not as a paper tube. `rrect_band` takes the same matrix `M` as every other builder
(`ctx.M_head`, `ctx.M_torso`) and a tag-free `Part`.
"""

import math

from .hair import rrect_azimuth


def rrect_band(part, key, M, group, a, b, r, z0, z1, lip=0.5, n=24, cx=0.0, cy=0.0, taper=None):
    """A band round a rounded rectangle of half sizes `a` (x) and `b` (y), corner radius `r`.

    `z0`..`z1` is the height, `lip` the step in at the top and bottom edge, `n` the number of
    points round (a multiple of 4 gives a symmetric result), `cx` and `cy` move the centre.
    `lip` 0 makes a plain wall of two rows (2 triangles per point), the cheapest band.
    `taper(z)` may return an (a, b) pair to follow a shape that changes with height; by default
    the wall is vertical. Returns the number of quads written, for the caller's budget.
    """
    def outline(az, size_a, size_b, radius):
        return rrect_azimuth(az, size_a, size_b, radius)

    if lip > 0:
        rows = [(z0, -lip), (z0 + lip * 0.6, 0.0), (z1 - lip * 0.6, 0.0), (z1, -lip)]
    else:
        rows = [(z0, 0.0), (z1, 0.0)]
    verts, faces = [], []
    for j in range(n):
        az = 2 * math.pi * j / n
        for z, inset in rows:
            ra, rb = (a, b) if taper is None else taper(z)
            x, y = outline(az, ra + inset, rb + inset, max(0.2, r + inset))
            verts.append((cx + x, cy + y, z))
    m = len(rows)
    for j in range(n):
        j1 = (j + 1) % n
        for i in range(m - 1):
            faces.append((j * m + i, j1 * m + i, j1 * m + i + 1, j * m + i + 1))
    part.mesh(key, verts, faces, group, M=M)
    return len(faces)
