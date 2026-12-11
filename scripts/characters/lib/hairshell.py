"""Skull-following hair shells and swept volumes, shared by the eight short-hair parts (N1b).

Pure maths plus Part methods (`mesh`, `tube`), no Blender import, so it can be read anywhere.
Lengths are in cm of the person frame; the head unit `u` is `ctx.shh` (about 1.24 cm). The head is a
box whose vertical edges have radius 9.5 u and whose top edge has radius 8.5 u (seg 2). Every
surface here is offset from that rounded box by a gap with the SAME corner radius plus the gap
("concentric"), so no skin shows at the corners and no slab stands off the skull.

Azimuth: `signed` degrees from the face, 0 at the front (+y), +-180 at the back.
"""

import math

from lib.hair import rrect_azimuth

RINGS = (0.0, 0.14, 0.30, 0.48, 0.66, 0.81, 0.92, 0.985)


class Skull:
    """The reference head's rounded section, hairline tables and top profile."""

    def __init__(self, ctx):
        self.hw, self.hd, self.h0, self.hh, self.h1 = ctx.hw, ctx.hd, ctx.h0, ctx.hh, ctx.h1
        self.u = u = ctx.shh
        self.r_top, self.r_bot, self.r_corner = 8.5 * u, 8.0 * u, 9.5 * u
        self.z_band = self.h1 - 8.5 * u

    def table(self, edge, deg):
        """Height at |azimuth| `deg` from a [(deg, fraction of head height)] table."""
        for k in range(len(edge) - 1):
            a0, v0 = edge[k]
            a1, v1 = edge[k + 1]
            if deg <= a1:
                return self.h0 + self.hh * (v0 + (v1 - v0) * (deg - a0) / (a1 - a0))
        return self.h0 + self.hh * edge[-1][1]

    def section(self, z):
        ax, ay = self.hw / 2, self.hd / 2
        inset = 0.0
        if z > self.h1 - self.r_top:
            q = min(1.0, (z - (self.h1 - self.r_top)) / self.r_top)
            inset = self.r_top * (1.0 - math.sqrt(max(0.0, 1.0 - q * q)))
        elif z < self.h0 + self.r_bot:
            q = min(1.0, (self.h0 + self.r_bot - z) / self.r_bot)
            inset = self.r_bot * (1.0 - math.sqrt(max(0.0, 1.0 - q * q)))
        return ax - inset, ay - inset, inset

    def surf(self, th, z, g, z_top=None, taper=2.0, gx=0.0, gy=0.0):
        """Point of the shell `g` cm off the skull at azimuth angle `th` (rad) and height `z`.

        Above the head top the shell narrows towards `z_top` along a super-ellipse of power `taper`
        (a high power keeps the walls upright and the top flat, a low one rounds it)."""
        ax, ay, inset = self.section(z)
        k = 1.0
        if z_top is not None and z > self.h1:
            q = min(1.0, (z - self.h1) / (z_top - self.h1))
            k = (1.0 - q ** taper) ** (1.0 / taper)
            ax, ay = ax * k, ay * k
        ax += g + gx
        ay += g + gy
        rr = min(max(self.r_corner - inset, 1.0 * self.u) * k + g, 0.95 * min(ax, ay))
        return rrect_azimuth(th, ax, ay, rr)

    def top_z(self, y):
        """Skull top height over the centre line at depth `y` (round over the front and back)."""
        cy = self.hd / 2 - self.r_top
        d = abs(y) - cy
        if d <= 0.0:
            return self.h1
        d = min(d, self.r_top)
        return self.h1 - self.r_top + math.sqrt(max(0.0, self.r_top ** 2 - d * d))

    def th(self, signed):
        return math.radians(90.0 + signed)


def dome(part, name, group, M, S, hairline, z_top, gap, taper=2.0, n=20, rings=RINGS,
         bulge=None):
    """A hollow cap from the hairline up over the crown, closed by a pole.

    `hairline(signed)` gives the bottom edge height at each azimuth, `bulge(signed, z)` an outward
    push (gx, gy) of the shell at that spot (the way a swept or raised mass leans)."""
    nr = len(rings)
    verts, faces = [], []
    for j in range(n):
        signed = (360.0 * j / n + 180.0) % 360.0 - 180.0
        th = S.th(signed)
        z0 = hairline(signed)
        for f in rings:
            z = z0 + (z_top - z0) * f
            gx, gy = bulge(signed, z) if bulge else (0.0, 0.0)
            x, y = S.surf(th, z, gap, z_top, taper, gx, gy)
            verts.append((x, y, z))
    verts.append((0.0, 0.0, z_top))
    pole = len(verts) - 1
    # signed = 0 is the face; the ring order j walks th upward, as in the legacy builders
    for j in range(n):
        j1 = (j + 1) % n
        for i in range(nr - 1):
            faces.append((j * nr + i, j1 * nr + i, j1 * nr + i + 1, j * nr + i + 1))
        faces.append((j * nr + nr - 1, j1 * nr + nr - 1, pole))
    part.mesh(name, verts, faces, group, M=M)


def band(part, name, group, M, S, lo, hi, gap, d0=60.0, na=18, rows=(0.0, 0.5, 1.0)):
    """A tapered band round the sides and the back, between height tables `lo(signed)` and
    `hi(signed)`, from `d0` degrees either side of the face round the back."""
    m = len(rows)
    verts, faces = [], []
    for k in range(na + 1):
        signed = d0 + (360.0 - 2 * d0) * k / na
        s = signed if signed <= 180.0 else signed - 360.0
        th = S.th(signed)
        zb, zt = lo(s), hi(s)
        for r in rows:
            z = zb + (zt - zb) * r
            x, y = S.surf(th, z, gap)
            verts.append((x, y, z))
    for k in range(na):
        for r in range(m - 1):
            faces.append((k * m + r, (k + 1) * m + r, (k + 1) * m + r + 1, k * m + r + 1))
    part.mesh(name, verts, faces, group, M=M)


def sweep(part, name, group, M, stations, sides=6, caps=True):
    """A swept soft volume (a roll, a tuft, a lock, a crest).

    `stations` is a list of (x, y, z, half_width, half_thickness, lateral) where `lateral` is the
    width direction (dx, dy, dz) at that station, usually (1, 0, 0); the thickness direction is
    perpendicular to both the path and the width. Faces are recalculated outwards by `tube`."""
    rings = []
    n = len(stations)
    for i, (x, y, z, w, t, lat) in enumerate(stations):
        x0, y0, z0 = stations[max(0, i - 1)][:3]
        x1, y1, z1 = stations[min(n - 1, i + 1)][:3]
        tx, ty, tz = x1 - x0, y1 - y0, z1 - z0
        tl = math.sqrt(tx * tx + ty * ty + tz * tz) or 1.0
        tx, ty, tz = tx / tl, ty / tl, tz / tl
        lx, ly, lz = lat
        d = lx * tx + ly * ty + lz * tz
        lx, ly, lz = lx - d * tx, ly - d * ty, lz - d * tz
        ll = math.sqrt(lx * lx + ly * ly + lz * lz) or 1.0
        lx, ly, lz = lx / ll, ly / ll, lz / ll
        nx, ny, nz = ty * lz - tz * ly, tz * lx - tx * lz, tx * ly - ty * lx
        ring = []
        for a in range(sides):
            ang = 2.0 * math.pi * a / sides + math.pi / sides
            cw, sw = math.cos(ang), math.sin(ang)
            ring.append((x + lx * w * cw + nx * t * sw, y + ly * w * cw + ny * t * sw,
                         z + lz * w * cw + nz * t * sw))
        rings.append(ring)
    part.tube(name, rings, group, M=M, closed=False, caps=caps)


def loaf(part, name, group, M, pts, x0=0.0, sides=8, caps=True):
    """A soft mass over the skull in the sagittal plane (a quiff, a roll, a crest base).

    `pts` is a list of (y, z_top, z_bottom, half_width) from the front to the back (or the other
    way); the cross-section is an ellipse spanning z_bottom..z_top, `half_width` wide, centred on
    x = `x0`. Give a z_bottom that is inside the cap so the mass sits on the hair, never floats."""
    stations = []
    for y, zt, zb, w in pts:
        stations.append((x0, y, 0.5 * (zt + zb), w, 0.5 * (zt - zb), (1.0, 0.0, 0.0)))
    sweep(part, name, group, M, stations, sides=sides, caps=caps)
