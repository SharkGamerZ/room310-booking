"""Helpers for the W16 "fun" parts (round 1212): face-front geometry, outlines, rings, tubes along a path.

A new module on purpose (editing an existing helper would change the source hash of every part that imports it).
Centimetres in the person frame, +y to the front, +z up, like every other part; every builder takes the matrix `M`
of the rig node (`ctx.M_head`, `ctx.M_torso`, ...). Runs inside Blender (it calls `Part` methods only, no bpy).
"""

import math


# --------------------------------------------------------------------------------------- the face

class Face:
    """Numbers of the head's front for glasses and face jewellery (the painted decal's grid, head frame)."""

    def __init__(self, ctx):
        hw, hd, h0, hh, shh = ctx.hw, ctx.hd, ctx.h0, ctx.hh, ctx.shh
        self.a, self.b = hw / 2, hd / 2
        self.r = 9.5 * shh                       # corner radius of the head box
        fx = self.a - self.r - 0.35
        fz0 = h0 + 8 * shh + 0.35
        fz1 = h0 + hh - 8.5 * shh - 0.35
        self.cw = 2 * fx / 8
        self.ch = (fz1 - fz0) / 16
        self.eye_x = fx - 2 * self.cw           # |x| of each eye centre
        self.eye_z = fz0 + 7.5 * self.ch
        self.nose_z = fz0 + 5.0 * self.ch
        self.mouth_z = fz0 + 2.5 * self.ch
        self.brow_z = fz0 + 10.0 * self.ch
        self.face_y = self.b + 0.22             # the decal plane
        self.h0, self.hh, self.h1 = h0, hh, h0 + hh
        self.shh = shh

    def head_y(self, x, off=0.0):
        """Front surface of the head at |x| (the box front, then round its rounded corner), plus `off` cm."""
        a, b, r = self.a, self.b, self.r + off
        over = abs(x) - (self.a - self.r)
        if over <= 0:
            return b + off
        return (b - self.r) + math.sqrt(max(0.0, r * r - over * over))


# ------------------------------------------------------------------------------------- outlines

def rrect(cx, cz, w, h, r, n=3):
    """Outline (x, z) of a rounded rectangle, counter-clockwise from the lower left, `n` points per corner."""
    r = min(r, w / 2 - 0.01, h / 2 - 0.01)
    pts = []
    for (qx, qz, a0) in ((1, 1, 0.0), (-1, 1, 90.0), (-1, -1, 180.0), (1, -1, 270.0)):
        ox, oz = cx + qx * (w / 2 - r), cz + qz * (h / 2 - r)
        for k in range(n):
            ang = math.radians(a0 + 90.0 * k / max(1, n - 1))
            pts.append((ox + r * math.cos(ang), oz + r * math.sin(ang)))
    return pts


def ellipse(cx, cz, rx, rz, n=12):
    return [(cx + rx * math.cos(2 * math.pi * k / n), cz + rz * math.sin(2 * math.pi * k / n)) for k in range(n)]


def heart(cx, cz, w, h):
    """A heart outline of 10 points, point down, `w` wide and `h` tall, centred on (cx, cz)."""
    rel = [(0.0, -0.50), (0.50, 0.02), (0.50, 0.26), (0.36, 0.46), (0.17, 0.50), (0.0, 0.34),
           (-0.17, 0.50), (-0.36, 0.46), (-0.50, 0.26), (-0.50, 0.02)]
    # counter-clockwise from the bottom tip: reverse so the order runs the other way round
    pts = [(cx + px * w, cz + pz * h) for px, pz in rel]
    return list(reversed(pts))


def star(cx, cz, r_out, r_in, n=5, tilt=90.0):
    pts = []
    for k in range(2 * n):
        r = r_out if k % 2 == 0 else r_in
        ang = math.radians(tilt + 180.0 * k / n)
        pts.append((cx + r * math.cos(ang), cz + r * math.sin(ang)))
    return pts


def grow(pts, d):
    """The outline pushed out (or in) by `d` cm from its centroid-normal, cheap and good for convex shapes."""
    cx = sum(p[0] for p in pts) / len(pts)
    cz = sum(p[1] for p in pts) / len(pts)
    out = []
    for x, z in pts:
        dx, dz = x - cx, z - cz
        ln = math.hypot(dx, dz) or 1.0
        out.append((x + dx / ln * d, z + dz / ln * d))
    return out


def plate(part, name, M, group, pts, y0, y1):
    """A flat shape extruded from y0 to y1 (a lens, a badge, a panel): `Part.prism` on an (x, z) outline."""
    part.prism(name, pts, y0, y1, group, M=M)


# ------------------------------------------------------------------------------------ tubes

def _rings(points, half_w, half_d, closed=False):
    """Four-point rings round a path (a flat wire, `half_w` wide in the path's side direction)."""
    rings = []
    count = len(points)
    for i, p in enumerate(points):
        nxt = points[(i + 1) % count] if closed else points[min(i + 1, count - 1)]
        prv = points[(i - 1) % count] if closed else points[max(i - 1, 0)]
        t = (nxt[0] - prv[0], nxt[1] - prv[1], nxt[2] - prv[2])
        tl = math.sqrt(t[0] ** 2 + t[1] ** 2 + t[2] ** 2) or 1.0
        t = (t[0] / tl, t[1] / tl, t[2] / tl)
        # side = t x up(+y); falls back to +x when the path runs along y
        s = (t[1] * 0 - t[2] * 1, t[2] * 0 - t[0] * 0, t[0] * 1 - t[1] * 0)
        sl = math.sqrt(s[0] ** 2 + s[1] ** 2 + s[2] ** 2)
        s = (1.0, 0.0, 0.0) if sl < 1e-6 else (s[0] / sl, s[1] / sl, s[2] / sl)
        u = (t[1] * s[2] - t[2] * s[1], t[2] * s[0] - t[0] * s[2], t[0] * s[1] - t[1] * s[0])
        hw_ = half_w[i] if isinstance(half_w, (list, tuple)) else half_w
        hd_ = half_d[i] if isinstance(half_d, (list, tuple)) else half_d
        rings.append([(p[0] + s[0] * sa * hw_ + u[0] * sb * hd_,
                       p[1] + s[1] * sa * hw_ + u[1] * sb * hd_,
                       p[2] + s[2] * sa * hw_ + u[2] * sb * hd_)
                      for sa, sb in ((1, 1), (-1, 1), (-1, -1), (1, -1))])
    return rings


def wire(part, name, M, group, points, half_w, half_d=None, closed=False, caps=True):
    """A four-sided wire through `points` (cm), `half_w` wide and `half_d` thick."""
    part.tube(name, _rings(points, half_w, half_w if half_d is None else half_d, closed), group, M=M,
              closed=closed, caps=caps and not closed)


def ring(part, name, M, group, centre, axis, R, r, n=12, sides=4):
    """A torus-like ring (hoop, halo, bangle): a closed wire of `n` stations round `centre`, in the plane
    whose normal is `axis` ('x', 'y' or 'z'), radius `R` to the wire centre, wire radius `r`."""
    cx, cy, cz = centre
    rings = []
    for k in range(n):
        a = 2 * math.pi * k / n
        c, s = math.cos(a), math.sin(a)
        if axis == 'z':
            p = (cx + R * c, cy + R * s, cz)
            radial, other = (c, s, 0.0), (0.0, 0.0, 1.0)
        elif axis == 'y':
            p = (cx + R * c, cy, cz + R * s)
            radial, other = (c, 0.0, s), (0.0, 1.0, 0.0)
        else:
            p = (cx, cy + R * c, cz + R * s)
            radial, other = (0.0, c, s), (1.0, 0.0, 0.0)
        rr = []
        for j in range(sides):
            b = 2 * math.pi * j / sides + math.pi / sides
            cb, sb = math.cos(b), math.sin(b)
            rr.append((p[0] + r * (cb * radial[0] + sb * other[0]),
                       p[1] + r * (cb * radial[1] + sb * other[1]),
                       p[2] + r * (cb * radial[2] + sb * other[2])))
        rings.append(rr)
    part.tube(name, rings, group, M=M, closed=True, caps=False)


def cone(part, name, M, group, base, r0, r1, h, seg=6):
    """An upright cone or tapered post from `base` (x, y, z): radius r0 at the base, r1 at the top."""
    part.cyl(name, base, r0, h, group, M=M, seg=seg, r2=r1)


def temples(part, M, group, face, z, hinge_x, half=0.3, back=4.0, clear=0.3, off=0.9):
    """Two glasses arms from the lens corner `hinge_x`, round the head's rounded front corner to the ear and a short
    way behind it. `z` is the height of the hinge, the arm drifts to the ear height."""
    a, b, r = face.a, face.b, face.r
    ear_z = face.h0 + 0.515 * face.hh
    for sx in (-1, 1):
        pts = [(sx * hinge_x, face.head_y(hinge_x) + off, z)]
        for deg in (45.0, 90.0):
            th = math.radians(deg)
            rr = r + clear
            pts.append((sx * (a - r + rr * math.sin(th)), (b - r) + rr * math.cos(th), z + (ear_z - z) * deg / 90.0))
        pts[-1] = (sx * (a + clear), b - r, ear_z)
        if back > 0:
            pts.append((sx * (a + clear), b - r - back, ear_z - 0.3))
        wire(part, 'temple%d' % sx, M, group, pts, half, half)


# ------------------------------------------------------------------------------------ head wear

def head_box(ctx, part, name, M, group, o, z0, z1, seg=2, top=True, extra=0.0, rt=None):
    """A rounded box concentric with the head's own bevel, `o` cm outside the skull, from z0 to z1.
    `top=False` leaves the top edge square (a cuff, a band); `extra` adds to both corner radii; `rt` sets the top
    edge radius (a flat-topped crown)."""
    hw, hd, shh = ctx.hw, ctx.hd, ctx.shh
    part.box(name, (-hw / 2 - o, -hd / 2 - o, z0), (hw / 2 + o, hd / 2 + o, z1), group, M=M,
             rv=9.5 * shh + o + extra, rt=(rt if rt is not None else 8.5 * shh + o + extra) if top else 0.0, seg=seg)


def brim(part, name, M, group, inner, outer, z_in, z_out, thick=0.9, n=20):
    """A flat or drooping hat brim: a closed ring solid (a tube of four-point rings round the head).
    `inner` and `outer` are (a, b, r): half sizes and corner radius of the two outlines; `z_in` is the top height at
    the inner edge, `z_out(az)` (or a number) the top height at the outer edge at azimuth `az` (radians)."""
    from lib.hair import rrect_azimuth
    rings = []
    for j in range(n):
        az = 2 * math.pi * j / n
        ix, iy = rrect_azimuth(az, inner[0], inner[1], inner[2])
        ox, oy = rrect_azimuth(az, outer[0], outer[1], outer[2])
        zo = z_out(az) if callable(z_out) else z_out
        rings.append([(ix, iy, z_in), (ox, oy, zo), (ox, oy, zo - thick), (ix, iy, z_in - thick)])
    part.tube(name, rings, group, M=M, closed=True, caps=False)


def head_arc(ctx, off, z_low, n=3, y=0.0):
    """A path over the top of the head from ear to ear, `off` cm outside the skull's section at y = 0: up the
    left side from `z_low`, round the top bevel, across, down the right side. For headbands and headphones."""
    a = ctx.hw / 2 + off
    R = 8.5 * ctx.shh + off
    cx, cz = a - R, ctx.h1 - 8.5 * ctx.shh
    pts = [(-a, y, z_low), (-a, y, cz)]
    for k in range(1, n + 1):
        th = math.pi - (math.pi / 2) * k / n
        pts.append((-cx + R * math.cos(th), y, cz + R * math.sin(th)))
    for k in range(1, n + 1):
        th = (math.pi / 2) * (1 - k / n)
        pts.append((cx + R * math.cos(th), y, cz + R * math.sin(th)))
    pts.append((a, y, z_low))
    return pts


# ------------------------------------------------------------------------------------------ hair

def half_dome(part, name, group, M, S, hairline, z_top, gap, s0, s1, m=10, mode='round', p=2.4, taper=2.0,
              rings=None, z_round=None, bulge=None):
    """Half of a hair cap: the columns from azimuth `s0` to `s1` (degrees from the face, positive to the
    person's left, so 0..180 is the left half and -180..0 the right one), closed by the same pole as the whole
    cap. Two halves with the same arguments meet exactly on the seam, so a two-tone cap has no crack.
    `mode` 'round' is `hairclump.round_dome` (superellipse section, power `p`, walls up to `z_round`), 'rrect'
    is `hairshell.dome` (concentric with the head box, `taper` closes the top)."""
    from lib.hairclump import round_point
    from lib.hairshell import RINGS
    rings = RINGS if rings is None else rings
    if z_round is None:
        z_round = S.h1 - 6.0 * S.u
    nr = len(rings)
    verts, faces = [], []
    for k in range(m + 1):
        signed = s0 + (s1 - s0) * k / m
        th = S.th(signed)
        z0 = hairline(signed)
        for f in rings:
            z = z0 + (z_top - z0) * f
            gx = bulge(signed, z)[0] if bulge else 0.0
            if mode == 'round':
                kk = 1.0
                if z > z_round:
                    q = min(1.0, (z - z_round) / (z_top - z_round))
                    kk = math.sqrt(max(0.0, 1.0 - q * q))
                x, y = round_point(S, th, min(z, z_round), gap, p, kk, gx)
            else:
                x, y = S.surf(th, z, gap, z_top, taper, gx, gx)
            verts.append((x, y, z))
    verts.append((0.0, 0.0, z_top))
    pole = len(verts) - 1
    for k in range(m):
        for i in range(nr - 1):
            faces.append((k * nr + i, (k + 1) * nr + i, (k + 1) * nr + i + 1, k * nr + i + 1))
        faces.append((k * nr + nr - 1, (k + 1) * nr + nr - 1, pole))
    part.mesh(name, verts, faces, group, M=M)


def strand_range(part, name, group, M, S, lo, hi, g_top, g_hem, s0, s1, na=12, rows=5, ease=1.6, ridge=0.9,
                 tooth=2.4, every=2, p=2.4):
    """`hairclump.strand_curtain` over the azimuth range `s0`..`s1` only (a half curtain, one side of a split
    style). Columns alternate locks (further out, hanging lower) and gaps."""
    from lib.hairclump import round_point
    verts, faces = [], []
    for k in range(na + 1):
        signed = s0 + (s1 - s0) * k / na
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
                g += (ridge if lock else -0.3 * ridge) * min(1.0, 1.4 * t)
            x, y = round_point(S, th, z, g, p)
            verts.append((x, y, z))
    for k in range(na):
        for r in range(rows - 1):
            faces.append((k * rows + r, (k + 1) * rows + r, (k + 1) * rows + r + 1, k * rows + r + 1))
    part.mesh(name, verts, faces, group, M=M)


def spike(part, name, group, M, base, direction, length, r0, bend=0.0, sag=0.0, sides=5, stations=3):
    """A hair spike: a tapering rope from `base` along `direction` for `length` cm, radius `r0` at the base and a
    point at the end. `bend` leans the tip further along +z less / `sag` lets it droop (cm of fall at the tip)."""
    from lib.hairc import rope
    dx, dy, dz = direction
    dl = math.sqrt(dx * dx + dy * dy + dz * dz) or 1.0
    dx, dy, dz = dx / dl, dy / dl, dz / dl
    pts, radii = [], []
    for i in range(stations):
        t = i / (stations - 1.0)
        pts.append((base[0] + dx * length * t, base[1] + dy * length * t, base[2] + dz * length * t - sag * t * t))
        radii.append(r0 * (1.0 - t) + 0.12)
    rope(part, name, group, M, pts, radii, sides=sides)


def sheet_ring(part, name, M, group, inner, outer, z_in, z_out, n=14):
    """A flat ring sheet (a ruff, a frill, a skirt): two points per station, double sided, so `n` stations cost
    4 n triangles. `inner` and `outer` are (a, b, r) rounded-rectangle outlines, `z_in` and `z_out(az)` the heights."""
    from lib.hair import rrect_azimuth
    rings = []
    for j in range(n):
        az = 2 * math.pi * j / n
        ix, iy = rrect_azimuth(az, inner[0], inner[1], inner[2])
        ox, oy = rrect_azimuth(az, outer[0], outer[1], outer[2])
        zo = z_out(az) if callable(z_out) else z_out
        rings.append([(ix, iy, z_in), (ox, oy, zo)])
    verts = [v for ring in rings for v in ring] + [v for ring in rings for v in ring]
    half = 2 * n
    faces = []
    for j in range(n):
        j2 = (j + 1) % n
        a, b, c, d = 2 * j, 2 * j + 1, 2 * j2 + 1, 2 * j2
        faces.append((a, b, c, d))
        faces.append((half + d, half + c, half + b, half + a))
    part.mesh(name, verts, faces, group, M=M)
