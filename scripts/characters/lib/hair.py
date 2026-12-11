"""Hair, beard and jaw helpers shared by the legacy builders, extracted from export.py (task T2).

Runs inside Blender (the helpers only call Part methods and use maths).
"""

import math


def hair_shell(part_obj, key, M, c, geo, o=1.6, top=2.5, back_z=0.30, front_z=0.80,
               side_y=-0.05, side_z=None, crown=8, fringe=True, teeth=0):
    """The mockup's continuous hair shell around the rounded head.

    Two cuts open the face: the wide window above `front_z` for the fringe and
    the lower window in front of `side_y` up to `side_z`, so the cheek and the
    near side of the head stay skin. The shell only adds a thin `o` rim round
    the crown and the back of the head; the face is not boxed in.
    """
    hw, hd, h0, hh, h1, shh = (geo['hw'], geo['hd'], geo['h0'], geo['hh'],
                               geo['h1'], geo['shh'])
    lo = (-hw / 2 - o, -hd / 2 - o, h0 + hh * back_z)
    hi = (hw / 2 + o, hd / 2 + o, h1 + top)
    sz = front_z if side_z is None else side_z
    cuts = [((-hw, hd * side_y, h0 - 10), (hw, hd, h0 + hh * sz)),
            ((-hw / 2 + 4 * shh, hd * 0.25, h0 - 10),
             (hw / 2 - 4 * shh, hd, h0 + hh * front_z))]
    part_obj.box(key + 'hshell', lo, hi, c, M=M, rv=10.5 * shh,
                 rt=crown * shh, rb=9 * shh, seg=2, cuts=cuts)
    # A rounded crown over the flat bevel plateau, so the top never reads as a
    # lid. It stays inside the 15% crown budget.
    dw = (hw + 2 * o) * 0.62
    dd = (hd + 2 * o) * 0.60
    part_obj.box(key + 'hdome', (-dw / 2, -dd / 2, min(h1 + top, h1 + 0.145 * hh) - 7 * shh),
                 (dw / 2, dd / 2, min(h1 + top, h1 + 0.145 * hh) + 0.8),
                 c, M=M, rv=dw * 0.30, rt=dw * 0.34, rb=0, seg=2)
    if fringe and teeth > 0:
        # A lightly broken front edge, only where the mockup keeps a straight
        # fringe line: one art pixel of unevenness, never fur.
        fw = (hw - 8 * shh) / teeth
        for k in range(teeth):
            x0 = -hw / 2 + 4 * shh + k * fw
            drop = (0.010 + (k % 3) * 0.018) * hh
            part_obj.box(key + 'fringe%d' % k,
                         (x0 - 0.1, hd / 2 - 0.8, h0 + hh * front_z - drop),
                         (x0 + fw + 0.1, hd / 2 + o, h0 + hh * front_z + 0.10 * hh),
                         c, M=M, rv=0.7 * shh, rb=0.9 * shh, seg=1)


def hair_bumps(part_obj, key, M, c, geo, pts, r=4.0, h=2.0):
    """Rounded knobs tucked into the crown, kept inside the 15% crown limit."""
    shh, h1, hh = geo['shh'], geo['h1'], geo['hh']
    cap = h1 + 0.145 * hh
    for k, (bx, by, bz) in enumerate(pts):
        rr = r * shh
        half = h * shh * 0.5
        zc = min(h1 + bz * shh, cap - half)
        part_obj.box(key + 'curl%d' % k,
                     (bx * shh - rr, by * shh - rr, zc - half),
                     (bx * shh + rr, by * shh + rr, zc + half),
                     c, M=M, rv=rr * 0.34, rt=rr * 0.30, seg=1)


def fringe_row(part_obj, key, M, c, geo, xs, z_lo, depth=3.0, w=4.6, front=2.8):
    """Hanging fringe locks over the forehead, ragged at the mockup's heights."""
    hd, shh, h0, hh, h1 = geo['hd'], geo['shh'], geo['h0'], geo['hh'], geo['h1']
    for k, (fx, zl) in enumerate(zip(xs, z_lo)):
        part_obj.box(key + 'fr%d' % k, ((fx - w) * shh, hd / 2 - depth, h0 + hh * zl),
                     ((fx + w) * shh, hd / 2 + front, h1 - 2),
                     c, M=M, rv=1.6 * shh, rb=1.6 * shh, seg=1)


def locks(part_obj, key, M, c, geo, pts, w=4.2, d=4.0, z_top=None):
    """Narrow hanging locks with uneven ends: pts = (x, y, z_bottom)."""
    h0, shh, hh = geo['h0'], geo['shh'], geo['hh']
    zt = h0 + hh * 0.55 if z_top is None else z_top
    for k, (x, y, zb) in enumerate(pts):
        part_obj.box(key + 'lock%d' % k, (x - w / 2, y - d / 2, h0 + zb * shh),
                     (x + w / 2, y + d / 2, zt), c, M=M,
                     rv=min(w, d) * 0.4, rb=min(w, d) * 0.45, seg=1)


def parting(part_obj, key, M, geo, col, top, x=0.0):
    """The 1 px centre (or side) part, a calm dark line on the crown."""
    hd, shh, h0, hh, h1 = geo['hd'], geo['shh'], geo['h0'], geo['hh'], geo['h1']
    w = 0.5 * shh
    part_obj.box(key + 'part-top', (x - w, -hd * 0.15, h1 + top - 0.4),
                 (x + w, hd * 0.28, h1 + top + 0.4), col, M=M, seg=1)
    part_obj.box(key + 'part-fr', (x - w, hd / 2 - 0.6, h0 + hh * 0.74),
                 (x + w, hd / 2 + 2.4, h1 + top - 1.0), col, M=M, seg=1)


def rrect_azimuth(theta, a, b, r):
    """Point on a rounded rectangle boundary along the ray `theta`, by bisection."""
    A, B = max(0.0, a - r), max(0.0, b - r)
    c, s = math.cos(theta), math.sin(theta)
    lo, hi = 0.0, 2.0 * max(a, b)
    for _ in range(48):
        k = (lo + hi) * 0.5
        dx = k * c - min(max(k * c, -A), A)
        dy = k * s - min(max(k * s, -B), B)
        if math.hypot(dx, dy) > r:
            hi = k
        else:
            lo = k
    return lo * c, lo * s


def hair_dome(part_obj, key, M, c, geo, top=3.0, rings=(0.0, 0.36, 0.64, 0.85),
              taper=2.6, edge=None, sides=16, grow=0.0):
    """A hollow cap over the whole scalp, open only at the hairline.

    The bottom edge follows the hairline: high over the forehead, at the ear
    tops on the sides, low at the nape. The surface is a scaled rounded
    rectangle closing over the crown, so no flat wall is left for the pixel
    pass to stripe and no scalp shows between the curls. `edge` overrides the
    default hairline (angle from the face -> fraction of the head height);
    `grow` pushes the whole cap that many head units further out, so a scarf
    can sit over the hair.
    """
    hw, hd, h0, hh, h1, shh = (geo['hw'], geo['hd'], geo['h0'], geo['hh'],
                               geo['h1'], geo['shh'])
    u = shh
    n = sides
    r_head = 8.5 * u
    rb_head = 8.0 * u
    r_corner = 11.9 * u
    z_top = h1 + top * u
    z_taper = h1
    # |angle from the face| (deg) -> hairline height as a fraction of the head
    if edge is None:
        edge = [(0, 0.82), (22.5, 0.80), (45, 0.76), (67.5, 0.66),
                (90, 0.64), (112.5, 0.46), (135, 0.34), (157.5, 0.20),
                (180, 0.12)]

    def margin(z):
        """Thin at the temples so the ears still show, thick over the crown."""
        t = min(1.0, max(0.0, (z - (h1 - 16 * u)) / (16 * u)))
        return (1.0 + 2.2 * t * t * (3.0 - 2.0 * t)) * u

    def hairline(deg):
        for k in range(len(edge) - 1):
            a0, v0 = edge[k]
            a1, v1 = edge[k + 1]
            if deg <= a1:
                return h0 + hh * (v0 + (v1 - v0) * (deg - a0) / (a1 - a0))
        return h0 + hh * edge[-1][1]

    def section(z):
        """The head's half extents at z, plus the hair margin.

        Follows the box's rounded top and bottom bevels, so the cap keeps a
        constant gap over the scalp instead of cutting into the crown.
        """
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
        if z > z_taper:
            q = (z - z_taper) / (z_top - z_taper)
            k = (1.0 - q ** taper) ** (1.0 / taper)
        mm = margin(z)
        return (ax + mm + grow * u) * k, (ay + mm + grow * u) * k

    verts, faces = [], []
    nr = len(rings)
    for j in range(n):
        th = 2 * math.pi * j / n
        phi = abs((math.degrees(th) - 90 + 180) % 360 - 180)
        z0 = hairline(phi)
        for f in rings:
            z = z0 + (z_top - z0) * f
            ax, ay = section(z)
            rr = min(r_corner, 0.95 * min(ax, ay))
            cx, cy = rrect_azimuth(th, ax, ay, rr)
            verts.append((cx, cy, z))
    verts.append((0.0, 0.0, z_top))
    pole = len(verts) - 1
    for j in range(n):
        j1 = (j + 1) % n
        for i in range(nr - 1):
            faces.append((j * nr + i, j1 * nr + i, j1 * nr + i + 1, j * nr + i + 1))
        faces.append((j * nr + nr - 1, j1 * nr + nr - 1, pole))
    part_obj.mesh(key + 'hcap', verts, faces, c, M=M)


def jaw_shell(key, M, p, geo, c, cham, edge_z, thickness):
    """One thin closed beard band hugging the jaw from sideburn to sideburn.

    `edge_z(a)` gives the bottom and top heights at azimuth `a` (degrees from
    the face, +-74 at the ends); `thickness(a, row)` how far each of the five
    rows stands proud of the head, in head units.
    """
    hw, hd, h0, hh, shh = (geo['hw'], geo['hd'], geo['h0'], geo['hh'],
                           geo['shh'])
    u = shh
    r_top, r_bot = 8.5 * u, 8.0 * u

    def section(z):
        ax, ay = hw / 2, hd / 2
        if z > geo['h1'] - r_top:
            q = min(1.0, (z - (geo['h1'] - r_top)) / r_top)
            inset = r_top * (1.0 - math.sqrt(max(0.0, 1.0 - q * q)))
            ax -= inset
            ay -= inset
        if z < h0 + r_bot:
            # follow the head's rounded bottom bevel: the jaw curves in
            q = min(0.985, (h0 + r_bot - z) / r_bot)
            inset = r_bot * (1.0 - math.sqrt(max(0.0, 1.0 - q * q)))
            ax -= inset
            ay -= inset
        return ax, ay

    def point(a, t, off):
        zb, zt = edge_z(a)
        z = zb + (zt - zb) * t
        ax, ay = section(z)
        # the head's own corner radius: a rounder section would sink the thin
        # shell into the head's chamfered corners
        rr = min(cham, 0.95 * min(ax, ay))
        th = math.radians(90.0 + a)
        cx, cy = rrect_azimuth(th, ax, ay, rr)
        co, si = math.cos(th), math.sin(th)
        x = cx + off * u * co
        # never cross the head's side silhouette
        lim = hw / 2 - 0.10 * u
        if abs(x) > lim:
            x = lim if x > 0 else -lim
        return (x, cy + off * u * si, z)

    # One closed band: an outer skin proud of the face, an inner one tucked
    # into the head, and a rim at the top, the bottom and both ends.
    na = 21
    azs = [-74.0 + 148.0 * i / (na - 1) for i in range(na)]
    rows = (0.0, 0.18, 0.5, 0.82, 1.0)
    nr = len(rows)
    verts = []
    for layer in (0, 1):
        for a in azs:
            for r in range(nr):
                off = thickness(a, r) if layer == 0 else -0.35
                verts.append(point(a, rows[r], off))

    def ix(layer, i, r):
        return layer * na * nr + i * nr + r

    faces = []
    for i in range(na - 1):
        for r in range(nr - 1):
            faces.append((ix(0, i, r), ix(0, i + 1, r),
                          ix(0, i + 1, r + 1), ix(0, i, r + 1)))
            faces.append((ix(1, i + 1, r), ix(1, i, r),
                          ix(1, i, r + 1), ix(1, i + 1, r + 1)))
        top = nr - 1
        faces.append((ix(0, i, top), ix(1, i, top), ix(1, i + 1, top),
                      ix(0, i + 1, top)))
        faces.append((ix(0, i, 0), ix(0, i + 1, 0), ix(1, i + 1, 0),
                      ix(1, i, 0)))
    for i, flip in ((0, False), (na - 1, True)):
        for r in range(nr - 1):
            quad = (ix(0, i, r), ix(1, i, r),
                    ix(1, i, r + 1), ix(0, i, r + 1))
            faces.append(quad[::-1] if flip else quad)
    p.mesh(key + 'beard', verts, faces, c, M=M)


def hair_lock(p, name, M, c, x, y, z_top, z_bot, w_top, w_bot, d_top, d_bot,
              bend_x=0.0, bend_y=0.0, wig=0.0, sides=5, bands=4):
    """A smooth tapered lock: an elliptical tube that narrows to a soft point,
    leaning and curling slightly on the way down (Pontarelli's long hair)."""
    verts, faces = [], []
    for k in range(bands + 1):
        t = k / bands
        z = z_top + (z_bot - z_top) * t
        cx = (x + bend_x * math.sin(math.pi * t) +
              wig * math.sin(math.pi * t) * math.sin(2.0 * math.pi * t))
        cy = y + bend_y * t
        rx = 0.5 * (w_top + (w_bot - w_top) * t)
        ry = 0.5 * (d_top + (d_bot - d_top) * t)
        for i in range(sides):
            a = 2 * math.pi * i / sides + 0.35
            verts.append((cx + rx * math.cos(a), cy + ry * math.sin(a), z))
    for k in range(bands):
        for i in range(sides):
            i1 = (i + 1) % sides
            a, b = k * sides + i, k * sides + i1
            c1, d1 = (k + 1) * sides + i1, (k + 1) * sides + i
            faces.append((a, d1, c1, b))
    top = len(verts)
    verts.append((x, y, z_top))
    for i in range(sides):
        faces.append((top, i, (i + 1) % sides))
    tip = len(verts)
    verts.append((x + bend_x * math.sin(math.pi), y + bend_y, z_bot - w_bot * 0.35))
    base = bands * sides
    for i in range(sides):
        faces.append((tip, base + (i + 1) % sides, base + i))
    p.mesh(name, verts, faces, c, M=M)
