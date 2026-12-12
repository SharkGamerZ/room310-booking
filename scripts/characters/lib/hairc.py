"""Helpers for the hair C styles (round 1212, N3): a round cap that never cuts the skull, plaits, ropes and tails.

Pure maths plus Part methods (`mesh`, `tube`, `lump`), no Blender import. Same conventions as `hairshell.py`
and `hairclump.py`: centimetres in the person frame, azimuth `signed` in degrees from the face (0 front, +-180 back).
A new module on purpose: editing `hairclump.py` would change the source hash of every part that imports it.

- `bowl`: a round cap (superellipse section in plan, rounded profile over the crown). The head is a rounded box,
  so a round shell can dip into its corners; `bowl` measures the skull along each ray and keeps at least `clear`
  cm of hair outside it. The top is a dome, not a table, so the back of the head does not read as a box.
- `part_line`: a darker strip laid on a `bowl` along the centre line (a parting).
- `plait`: a braid as a chain of lumps that lean left and right in two tones, so it reads as plaited at room size.
- `rope`: a tapering lock (dreadlock, tail, wing) through a list of points.
"""

import math

from lib.hair import rrect_azimuth


def skull_r(S, th, z):
    """Distance from the head axis to the skull surface along the ray `th` at height `z` (0 above the head)."""
    if z >= S.h1 or z <= S.h0 - 1.0:
        return 0.0
    ax, ay, inset = S.section(z)
    rr = min(max(S.r_corner - inset, 1.0 * S.u), 0.95 * min(ax, ay))
    x, y = rrect_azimuth(th, ax, ay, rr)
    return math.hypot(x, y)


def super_r(th, a, b, p):
    """Radius along the ray `th` of the superellipse |x/a|^p + |y/b|^p = 1."""
    c, s = abs(math.cos(th)), abs(math.sin(th))
    return 1.0 / (((c / a) ** p + (s / b) ** p) ** (1.0 / p))


class Bowl:
    """The shape of a `bowl` cap, so other pieces (partings, buns, tails) can sit on it."""

    def __init__(self, S, z_top, gap, p=2.3, z_round=None, vpow=2.2, clear=1.2, yc=0.0):
        self.S, self.z_top, self.gap, self.p, self.vpow, self.clear, self.yc = S, z_top, gap, p, vpow, clear, yc
        self.z_round = S.h0 + 0.66 * S.hh if z_round is None else z_round
        ax, ay, _ = S.section(S.h0 + 0.5 * S.hh)
        self.a, self.b = ax + gap, ay + gap

    def k(self, z):
        if z <= self.z_round:
            return 1.0
        q = min(1.0, (z - self.z_round) / (self.z_top - self.z_round))
        return max(0.0, 1.0 - q ** self.vpow) ** (1.0 / self.vpow)

    def r(self, th, z, extra=0.0):
        k = self.k(z)
        extra *= min(1.0, 1.6 * k)
        base = super_r(th, self.a, self.b, self.p) * k + extra
        return max(base, skull_r(self.S, th, z) + self.clear + max(0.0, extra))

    def point(self, signed, z, extra=0.0):
        th = self.S.th(signed)
        r = self.r(th, z, extra)
        return r * math.cos(th), r * math.sin(th) + self.yc, z

    def height(self, x, y):
        """Height of the cap over the plan point (x, y), by bisection on z (for pieces laid on top)."""
        th = math.atan2(y - self.yc, x)
        d = math.hypot(x, y - self.yc)
        lo, hi = self.S.h0, self.z_top
        if self.r(th, lo) < d:
            return lo
        for _ in range(40):
            mid = 0.5 * (lo + hi)
            if self.r(th, mid) >= d:
                lo = mid
            else:
                hi = mid
        return lo


def bowl(part, name, group, M, B, hairline, n=20, rings=(0.0, 0.18, 0.38, 0.58, 0.76, 0.9, 0.975), bulge=None):
    """The cap of `Bowl` B from the hairline `hairline(signed)` up to its pole. `bulge(signed, z)` adds cm out."""
    nr = len(rings)
    verts, faces = [], []
    for j in range(n):
        signed = (360.0 * j / n + 180.0) % 360.0 - 180.0
        z0 = hairline(signed)
        for f in rings:
            z = z0 + (B.z_top - z0) * f
            g = bulge(signed, z)[0] if bulge else 0.0
            verts.append(B.point(signed, z, g))
    verts.append((0.0, B.yc, B.z_top))
    pole = len(verts) - 1
    for j in range(n):
        j1 = (j + 1) % n
        for i in range(nr - 1):
            faces.append((j * nr + i, j1 * nr + i, j1 * nr + i + 1, j * nr + i + 1))
        faces.append((j * nr + nr - 1, j1 * nr + nr - 1, pole))
    part.mesh(name, verts, faces, group, M=M)


def part_line(part, name, group, M, B, z_front, z_back, width=2.6, steps=5, lift=0.45):
    """A parting: a strip `width` cm wide on the cap along the centre line, from the front hairline height
    `z_front` up over the pole and down the back to `z_back` (pass `z_front` None to start at the pole)."""
    S = B.S
    zr = B.z_round + 0.35 * (B.z_top - B.z_round)
    stations = []
    if z_front is not None:
        stations += [(0.0, z_front + (B.z_top - z_front) * k / steps) for k in range(steps)]
    stations += [(180.0, B.z_top - (B.z_top - z_back) * k / steps) for k in range(steps + 1)]
    cz = S.h0 + 0.45 * S.hh
    verts, faces = [], []
    for signed, z in stations:
        x0, y0, z0 = B.point(signed, min(z, B.z_top - 0.3))
        row = []
        for side in (-1.0, 0.0, 1.0):
            dx = side * width / 2
            if z0 < zr:
                r = math.hypot(x0, y0 - B.yc) or 1.0
                d = math.degrees(dx / r) * (1.0 if signed == 0.0 else -1.0)
                x, y, zz = B.point(signed + d, z0)
            else:
                x, y = dx, y0
                zz = B.height(x, y)
            v = (x, y - B.yc, zz - cz)
            ln = math.sqrt(v[0] ** 2 + v[1] ** 2 + v[2] ** 2) or 1.0
            row.append((x + v[0] / ln * lift, y + v[1] / ln * lift, zz + v[2] / ln * lift))
        verts += row
    for k in range(len(stations) - 1):
        for c in range(2):
            faces.append((k * 3 + c, (k + 1) * 3 + c, (k + 1) * 3 + c + 1, k * 3 + c + 1))
    part.mesh(name, verts, faces, group, M=M)


def lobes(width=14.0, depth=1.4, swell=0.9, at=(180.0,)):
    """A `bulge` that cuts a groove `depth` cm deep and `width` degrees wide at the azimuths `at` and swells the
    rest by `swell` cm: hair parted into two rounded halves instead of one wall."""

    def bulge(signed, z):
        g = swell
        for a in at:
            d = abs((signed - a + 180.0) % 360.0 - 180.0)
            if d < width:
                g -= (depth + swell) * (1.0 - d / width) ** 1.5
        return g, g

    return bulge


def add(*bulges):
    """Sum of several `bulge(signed, z)` functions."""

    def bulge(signed, z):
        g = sum(b(signed, z)[0] for b in bulges)
        return g, g

    return bulge


def _frame(pts, i):
    x0, y0, z0 = pts[max(0, i - 1)]
    x1, y1, z1 = pts[min(len(pts) - 1, i + 1)]
    tx, ty, tz = x1 - x0, y1 - y0, z1 - z0
    tl = math.sqrt(tx * tx + ty * ty + tz * tz) or 1.0
    return tx / tl, ty / tl, tz / tl


def fringe(part, name, group, M, B, A, top, bottom, extra, na=12, ridge=0.8, tooth=0.8, under=None, depth=2.2):
    """A blunt fringe across the front from azimuth -`A` to `A`: columns from `top(a)` (tuck it under the cap
    rim) down to `bottom(a)`, `extra` cm over the cap, every other column `ridge` cm proud and `tooth` cm
    longer (strands, a nearly straight cut). `under` (a group) adds the cut face: a strip from the bottom edge
    `depth` cm back toward the face, which the room camera sees as a dark line under the fringe."""
    verts, faces, cut = [], [], []
    for k in range(na + 1):
        signed = -A + 2.0 * A * k / na
        lock = k % 2 == 0 and 0 < k < na
        zb = bottom(abs(signed)) - (tooth if lock else 0.0)
        zt = top(abs(signed))
        g = extra + (ridge if lock else 0.0)
        for z, gg in ((zt, extra), (0.5 * (zt + zb), g), (zb, g)):
            verts.append(B.point(signed, z, gg))
        cut.append((B.point(signed, zb, g), B.point(signed, zb + 0.4, g - depth)))
    for k in range(na):
        for r in range(2):
            faces.append((k * 3 + r, (k + 1) * 3 + r, (k + 1) * 3 + r + 1, k * 3 + r + 1))
    part.mesh(name, verts, faces, group, M=M)
    if under is not None:
        v2, f2 = [], []
        for a, b in cut:
            v2 += [a, b]
        for k in range(na):
            f2.append((k * 2, (k + 1) * 2, (k + 1) * 2 + 1, k * 2 + 1))
        part.mesh(name + '-cut', v2, f2, under, M=M)


def rope(part, name, group, M, pts, radii, sides=5, twist=0.0, flat=1.0, side_hint=(1.0, 0.0, 0.0)):
    """A tube through `pts` with one radius per point (taper to a point with a small last radius). `flat` < 1
    squashes the section across `side_hint` (a flat lock), `twist` turns the ring each station (radians)."""
    rings = []
    for i, (x, y, z) in enumerate(pts):
        tx, ty, tz = _frame(pts, i)
        lx, ly, lz = side_hint
        d = lx * tx + ly * ty + lz * tz
        lx, ly, lz = lx - d * tx, ly - d * ty, lz - d * tz
        ll = math.sqrt(lx * lx + ly * ly + lz * lz)
        if ll < 1e-6:
            lx, ly, lz = 0.0, 1.0, 0.0
            d = ly * ty
            lx, ly, lz = -d * tx, ly - d * ty, -d * tz
            ll = math.sqrt(lx * lx + ly * ly + lz * lz) or 1.0
        lx, ly, lz = lx / ll, ly / ll, lz / ll
        nx, ny, nz = ty * lz - tz * ly, tz * lx - tx * lz, tx * ly - ty * lx
        r = radii[i]
        ring = []
        for s in range(sides):
            a = 2.0 * math.pi * s / sides + twist * i + math.pi / sides
            c, sn = math.cos(a), math.sin(a)
            ring.append((x + r * (c * lx * flat + sn * nx), y + r * (c * ly * flat + sn * ny),
                         z + r * (c * lz * flat + sn * nz)))
        rings.append(ring)
    part.tube(name, rings, group, M=M, closed=False, caps=True)


def plait(part, name, groups, M, top, bottom, n, w, lean=0.35, out=(1.0, 0.0, 0.0)):
    """A braid from `top` to `bottom` (points, cm) as `n` lumps in two rows that lean left and right in turn,
    in the two tones `groups` (light, dark). `w` is the lump half-width. `out` is the braid's sideways
    direction (the lean goes along it). Each lump is a 20-face icosahedron: about 20 n triangles."""
    tx, ty, tz = (bottom[0] - top[0], bottom[1] - top[1], bottom[2] - top[2])
    for i in range(n):
        t = (i + 0.5) / n
        x, y, z = top[0] + tx * t, top[1] + ty * t, top[2] + tz * t
        sx = 1.0 if i % 2 == 0 else -1.0
        taper = 1.0 - 0.22 * t
        c = (x + out[0] * sx * lean * w, y + out[1] * sx * lean * w, z)
        L = math.sqrt(tx * tx + ty * ty + tz * tz) / n
        # each lump is longer than wide, tilted across the braid (the herringbone of a plait)
        rot = math.atan2(out[1], out[0])
        part.lump('%s%d' % (name, i), c, 1.0, groups[i % 2], M=M,
                  scale=(w * taper, w * 0.82 * taper, 0.62 * L), rot=rot)


__all__ = ['skull_r', 'super_r', 'Bowl', 'bowl', 'part_line', 'lobes', 'add', 'fringe', 'rope', 'plait']
