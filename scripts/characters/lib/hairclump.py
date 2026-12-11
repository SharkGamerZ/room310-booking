"""Hair that reads as hair, not as a helmet: clumped clouds, strand ridges, scalloped hems and coiled buns.

Round 1211b (hair round 2). Pure maths plus Part methods (`mesh`, `tube`), no Blender import, same conventions
as `hairshell.py` (centimetres of the person frame, azimuth `signed` in degrees from the face, 0 at the front).

Why these shapes: at room size (28-30 px per metre) a head is about 12 art pixels wide, so a smooth ellipsoid or a
flat-topped shell reads as a helmet. The pixel pass shades every flat facet by its normal (light, base, dark), so
the cheapest way to say "hair" is to break the surface into facets that face different ways and to break the
silhouette into bumps or points:

- `cloud`: an ellipsoid whose vertices are pushed out and in on a staggered lattice. Each bump becomes a small
  pyramid of facets (one lit, one dark), the outline turns scalloped, and the lowest row waves up and down so the
  hairline is not a ruled edge. Used for the afro and the curly styles.
- `ridges`: a `bulge` for `hairshell.dome` that raises every other meridian, so a cap shows combed strands that
  run from the hairline to the crown and fade out there.
- `strand_curtain`: `hairlong.curtain` with ridged columns and a hem cut into points, so long hair hangs as locks.
- `coil`: a bun wound as a tapering spiral tube, so a bun reads as twisted hair, not as a ball.
"""

import math

from lib.hairshell import RINGS


def _wave(j, r):
    """+1 on a bump, -1 between bumps: a lattice staggered every other row, so bumps tile like scales."""
    return 1.0 if (j + r) % 2 == 0 else -1.0


def _puff(j, r):
    """Isolated puffs: a bump on every other column of every other row, the next bump row shifted by one column,
    the rows between sit in. A checkerboard would make diagonal ridges (the quads split along one diagonal)."""
    if r % 2:
        return -0.55
    return 1.0 if (j + r // 2) % 2 == 0 else -0.2


def cloud(rim_part, crown_part, name, group, M, S, edge, ax, ay, z_top, zc=None, yc=0.0, n=24,
          rows=(0.0, 0.1, 0.22, 0.36, 0.5, 0.64, 0.77, 0.88, 0.96, 1.0), amp=1.6, wave=1.4, rim_rows=2,
          dark=None, wall=False):
    """A clumped ellipsoid from the hairline `edge(signed)` up to `z_top`.

    `ax`, `ay` are the half-width and half-depth at the widest row (centre `zc`, `yc` shifts it back), `amp` the
    in/out push of the bumps in cm, `wave` the up/down wave of the hairline in cm. The lowest `rim_rows` rows go
    to `rim_part` (always shown), the rest to `crown_part` (a cap hides it). `dark`, when given, is the group of
    the bump valleys' lowest row, a dark lining that makes the hairline read as depth. `wall` keeps the full
    width below `zc` (hair that hangs straight down the sides and the nape instead of closing under the ball)."""
    if zc is None:
        zc = S.h0 + 0.52 * S.hh
    rz = z_top - zc
    grid = []
    for j in range(n):
        signed = (360.0 * j / n + 180.0) % 360.0 - 180.0
        th = S.th(signed)
        z0 = edge(signed)
        col = []
        for r, f in enumerate(rows):
            z = z0 + (z_top - z0) * f
            if r == 0:
                z += wave * _wave(j, 1)
            q = max(-1.0, min(1.0, (z - zc) / rz))
            if wall and q < 0.0:
                q = 0.0
            k = math.sqrt(max(0.0, 1.0 - q * q))
            # the bumps fade out at the pole, or the top closes into a star
            push = amp * _puff(j, r) * (1.0 if f < 0.9 else 0.4)
            px = (ax * k + push * k) * math.cos(th)
            py = (ay * k + push * k) * math.sin(th) + yc
            col.append((px, py, z))
        grid.append(col)
    nr = len(rows)

    def mesh(target, label, r0, r1, pole):
        verts, faces = [], []
        for j in range(n):
            for r in range(r0, r1 + 1):
                verts.append(grid[j][r])
        m = r1 - r0 + 1
        for j in range(n):
            j1 = (j + 1) % n
            for r in range(m - 1):
                faces.append((j * m + r, j1 * m + r, j1 * m + r + 1, j * m + r + 1))
        if pole:
            verts.append((0.0, yc, z_top))
            p = len(verts) - 1
            for j in range(n):
                faces.append((j * m + m - 1, ((j + 1) % n) * m + m - 1, p))
        target.mesh(label, verts, faces, group, M=M)

    mesh(rim_part, name + '-rim', 0, rim_rows - 1 if rim_rows > 1 else 1, False)
    mesh(crown_part, name, rim_rows - 1 if rim_rows > 1 else 1, nr - 1, True)
    if dark is not None:
        # a dark lining just inside the hairline, seen under the bumps from the room camera
        verts, faces = [], []
        for j in range(n):
            x, y, z = grid[j][0]
            cx, cy = 0.0, yc
            verts.append((cx + (x - cx) * 0.94, cy + (y - cy) * 0.94, z + 0.4))
            verts.append((cx + (x - cx) * 0.94, cy + (y - cy) * 0.94, z + 3.2))
        for j in range(n):
            j1 = (j + 1) % n
            faces.append((j * 2, j * 2 + 1, j1 * 2 + 1, j1 * 2))
        rim_part.mesh(name + '-lining', verts, faces, dark, M=M)


def ridges(n, amp, z_lo, z_hi, every=2, phase=0):
    """A `bulge(signed, z)` for `hairshell.dome` with `n` columns: every `every`-th meridian stands `amp` cm out,
    full strength from `z_lo` up to the middle and fading to nothing at `z_hi` (the crown), so combed strands
    run up the cap and meet at the top instead of making a star. `phase` 1 moves the ridges off the centre line
    (a parting runs there)."""

    def bulge(signed, z):
        j = int(round(((signed + 180.0) % 360.0) * n / 360.0)) % n
        if (j + phase) % every:
            return 0.0, 0.0
        t = (z - z_lo) / max(1e-6, z_hi - z_lo)
        fade = 1.0 if t < 0.55 else max(0.0, 1.0 - (t - 0.55) / 0.45)
        g = amp * fade
        return g, g

    return bulge


def toothed(edge, n, depth, within=50.0):
    """A hairline `edge(signed)` for a `dome` of `n` columns whose front (|azimuth| < `within`) is cut into
    fringe points: every other column hangs `depth` cm lower, so the fringe is a row of locks, not a ruled line."""

    def line(signed):
        z = edge(signed)
        if abs(signed) < within:
            j = int(round(((signed + 180.0) % 360.0) * n / 360.0)) % n
            if j % 2 == 0:
                z -= depth
        return z

    return line


def round_point(S, th, z, g, p=2.4, k=1.0, gx=0.0):
    """A point on a superellipse section (power `p`) round the skull at height `z`, `g` cm off its half-axes.

    The head is a rounded box; hair that follows it (`Skull.surf`) reads as a cube in the pixel pass. A
    superellipse of power 2.4 with a 3 cm gap still clears the head's vertical corners (checked: the corner point
    of the reference head lies at 0.91 of the section) but its outline is round, so a cap or a curtain reads as a
    mass of hair. `k` scales the section (the dome closing over the crown), `gx` pushes it further out."""
    ax, ay, _ = S.section(z)
    a, b = (ax + g + gx) * k, (ay + g + gx) * k
    c, sn = math.cos(th), math.sin(th)
    e = 2.0 / p
    return a * math.copysign(abs(c) ** e, c), b * math.copysign(abs(sn) ** e, sn)


def round_dome(part, name, group, M, S, hairline, z_top, gap, p=2.4, n=20, rings=RINGS, z_round=None,
               bulge=None, puff=0.0):
    """`hairshell.dome` on a round section: straight walls from the hairline up to `z_round` (default 6 head
    units under the head top), then a quarter ellipse closing at `z_top`. `bulge(signed, z)` adds (g, g); `puff`
    (cm) adds the isolated bumps of `cloud`, a short textured crop instead of a smooth shell."""
    if z_round is None:
        z_round = S.h1 - 6.0 * S.u
    nr = len(rings)
    verts, faces = [], []
    for j in range(n):
        signed = (360.0 * j / n + 180.0) % 360.0 - 180.0
        th = S.th(signed)
        z0 = hairline(signed)
        for i, f in enumerate(rings):
            z = z0 + (z_top - z0) * f
            k = 1.0
            if z > z_round:
                q = min(1.0, (z - z_round) / (z_top - z_round))
                k = math.sqrt(max(0.0, 1.0 - q * q))
            gx = bulge(signed, z)[0] if bulge else 0.0
            if puff and 0 < i < nr - 1:
                gx += puff * _puff(j, i)
            # the walls take the section at the hairline height, not the skull's narrowing top
            x, y = round_point(S, th, min(z, z_round), gap, p, k, gx)
            verts.append((x, y, z))
    verts.append((0.0, 0.0, z_top))
    pole = len(verts) - 1
    for j in range(n):
        j1 = (j + 1) % n
        for i in range(nr - 1):
            faces.append((j * nr + i, j1 * nr + i, j1 * nr + i + 1, j * nr + i + 1))
        faces.append((j * nr + nr - 1, j1 * nr + nr - 1, pole))
    part.mesh(name, verts, faces, group, M=M)


def strand_curtain(part, name, group, M, S, lo, hi, g_top, g_hem, d0=62.0, na=24, rows=6, ease=1.6, ridge=0.9,
                   tooth=2.4, every=2, p=None):
    """`hairlong.curtain` cut into locks: every `every`-th column stands `ridge` cm further out (a lock) and hangs
    `tooth` cm lower (its point), the columns between sit back and end higher. The hem turns into a row of points
    and the sheet shows vertical light and shade bands at room size."""
    verts, faces = [], []
    for k in range(na + 1):
        signed = d0 + (360.0 - 2 * d0) * k / na
        s = signed if signed <= 180.0 else signed - 360.0
        th = S.th(signed)
        lock = (k % every) == 0
        end = k == 0 or k == na
        zb, zt = lo(abs(s)), hi(abs(s))
        if not end:
            zb += -tooth if lock else 0.6 * tooth
        for r in range(rows):
            t = 1.0 - r / (rows - 1.0)
            z = zb + (zt - zb) * (1.0 - t)
            g = g_top + (g_hem - g_top) * t ** ease
            if not end:
                # the ridge grows from nothing under the cap to full at the hem
                g += (ridge if lock else -0.3 * ridge) * min(1.0, 1.4 * t)
            if p is None:
                x, y = S.surf(th, z, g)
            else:
                x, y = round_point(S, th, z, g, p)
            verts.append((x, y, z))
    for k in range(na):
        for r in range(rows - 1):
            faces.append((k * rows + r, (k + 1) * rows + r, (k + 1) * rows + r + 1, k * rows + r + 1))
    part.mesh(name, verts, faces, group, M=M)


def coil(part, name, group, M, centre, radius, height, turns=1.6, stations=13, sides=5, thick=None, axis_tilt=(0.0, 0.0)):
    """A bun wound as a spiral: a tube that starts wide at the base and climbs inward to a small top, so the
    pixel pass shades every turn on its own and the bun reads as twisted hair. `centre` is the base centre,
    `radius` the base radius of the spiral, `height` its rise, `axis_tilt` (dx, dy) leans the top over."""
    cx, cy, cz = centre
    if thick is None:
        thick = 0.55 * radius
    pts = []
    for i in range(stations):
        t = i / (stations - 1.0)
        a = 2.0 * math.pi * turns * t
        r = radius * (1.0 - 0.72 * t)
        x = cx + r * math.cos(a) + axis_tilt[0] * t
        y = cy + r * math.sin(a) + axis_tilt[1] * t
        z = cz + height * t
        w = thick * (1.0 - 0.45 * t)
        pts.append((x, y, z, w))
    rings = []
    for i, (x, y, z, w) in enumerate(pts):
        x0, y0, z0 = pts[max(0, i - 1)][:3]
        x1, y1, z1 = pts[min(len(pts) - 1, i + 1)][:3]
        tx, ty, tz = x1 - x0, y1 - y0, z1 - z0
        tl = math.sqrt(tx * tx + ty * ty + tz * tz) or 1.0
        tx, ty, tz = tx / tl, ty / tl, tz / tl
        # first normal: up, made perpendicular to the path; second: path x first
        ux, uy, uz = 0.0, 0.0, 1.0
        d = ux * tx + uy * ty + uz * tz
        ux, uy, uz = ux - d * tx, uy - d * ty, uz - d * tz
        ul = math.sqrt(ux * ux + uy * uy + uz * uz) or 1.0
        ux, uy, uz = ux / ul, uy / ul, uz / ul
        vx, vy, vz = ty * uz - tz * uy, tz * ux - tx * uz, tx * uy - ty * ux
        ring = []
        for s in range(sides):
            ang = 2.0 * math.pi * s / sides
            c, sn = math.cos(ang), math.sin(ang)
            ring.append((x + w * (c * ux + sn * vx), y + w * (c * uy + sn * vy), z + w * (c * uz + sn * vz)))
        rings.append(ring)
    part.tube(name, rings, group, M=M, closed=False, caps=True)


__all__ = ['RINGS', 'cloud', 'ridges', 'toothed', 'round_point', 'round_dome', 'strand_curtain', 'coil']
