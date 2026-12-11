"""Modelled glasses (swept tubes), extracted from export.py (task T2). Runs inside Blender."""

import math

from mathutils import Vector


def glasses_wire_mesh(part_obj, key, M, geo, spec):
    """Modelled glasses: two lens rims, a bridge, optional nose pads and a
    temple on each side, all swept square-section tubes.

    Opt-in through the look key `glasses_mesh`, e.g.

        glasses_mesh=dict(group='glasses', lens_w=4.0, lens_h=3.9, n=2.0, pads=True)

    Each lens is a superellipse round its painted eye (face_grid columns 1..2
    and 5..6, rows 6..8 of the 8 x 16 face decal), so the frame follows the
    eyes at any head size. Sizes are authored for a 1.75 m head and scale with
    the head. Keys:

      group           frame colour group (one of GLASSES_DETAIL_GROUPS)
      lens_w, lens_h  centreline half width / half height of one lens
      dx, dz          lens centre offset from the eye: outwards, up
      n               superellipse exponent: 2 round, 3 soft square, 5+ rectangle
      n_bottom        exponent of the lower half (panto: round bottom)
      taper           width of the lower half relative to the upper half
      lift            cat-eye: raise the outer top corner
      segments        points per rim (a multiple of 4)
      section         rim width seen from the front
      top_section     rim width at the top of the lens (thick acetate brow)
      depth           rim thickness front to back
      stand           gap between the face and the back of the frame
      bridge          'arch' (wire) or 'saddle' (acetate); `arch` height
      double_bridge   a second straight bar between the lens tops
      pads, pad_arm   silicone nose pads, on short arms (wire frames)
      bridge_points   3 for a cheap two-segment arch
      glint           a thin light streak in the upper outer lens corner
      temple_section, temple_clear, temple_back   the arms: thickness,
                      clearance from the head, run behind the ear

    Geometry is built in the head frame, so the exporter parents it to the head
    node and it follows the head, head scale included.
    """
    hw, hd, h0, hh, h1, shh = (geo['hw'], geo['hd'], geo['h0'], geo['hh'],
                               geo['h1'], geo['shh'])
    k = shh / 1.24
    group = spec.get('group', 'glasses')
    section = spec.get('section', 0.55)
    top_section = spec.get('top_section', section)
    depth = spec.get('depth', 0.62)
    ax = spec.get('lens_w', 3.9) * k
    az = spec.get('lens_h', 3.4) * k
    dx = spec.get('dx', 0.5) * k
    dz = spec.get('dz', 0.0) * k
    n_top = spec.get('n', 2.0)
    n_bot = spec.get('n_bottom', n_top)
    taper = spec.get('taper', 1.0)
    lift = spec.get('lift', 0.0)
    segs = spec.get('segments', 16)
    stand = spec.get('stand', 1.0)
    temple_section = spec.get('temple_section', 0.5)
    clear = spec.get('temple_clear', 0.25)
    temple_back = spec.get('temple_back', 5.4)

    # the face decal, exactly as person() lays it down
    cham = 9.5 * shh
    fx = hw / 2 - cham - 0.35
    fz0 = h0 + 8 * shh + 0.35
    fz1 = h1 - 8.5 * shh - 0.35
    cw = 2 * fx / 8
    ch = (fz1 - fz0) / 16
    eye_cx = fx - 2 * cw                       # |x| of each eye centre
    eye_cz = fz0 + 7.5 * ch
    lens_cx = eye_cx + dx
    lens_cz = eye_cz + dz

    # the frame stands off the face and wraps with the head's rounded front
    # corners, so the outer rims never float off the cheeks in 3/4 views
    a, b, r = hw / 2, hd / 2, cham
    face_y = b + 0.22
    centre_y = face_y + stand + depth / 2

    def head_y(x):
        over = abs(x) - (a - r)
        if over <= 0:
            return b
        return (b - r) + math.sqrt(max(0.0, r * r - over * over))

    def frame_y(x):
        return centre_y - (b - head_y(x))

    def spow(value, p):
        return math.copysign(abs(value) ** p, value)

    def lens_point(t):
        """Lens centreline at angle t: u outwards (away from the nose), v up."""
        c, s_ = math.cos(t), math.sin(t)
        n = n_top if s_ >= 0 else n_bot
        u = ax * spow(c, 2.0 / n)
        v = az * spow(s_, 2.0 / n)
        if v < 0:
            u *= taper
        elif lift:
            v += lift * k * max(0.0, u / ax) ** 2
        return u, v

    def rim_x(v_frac, outer):
        """|x| of the rim centreline at height v_frac * az, inner or outer."""
        n = n_top if v_frac >= 0 else n_bot
        u = ax * (1.0 - abs(v_frac) ** n) ** (1.0 / n)
        if v_frac < 0:
            u *= taper
        return lens_cx + u if outer else lens_cx - u

    def rings_for(points, widths, half_d, closed):
        rings = []
        count = len(points)
        for i, point in enumerate(points):
            if closed:
                nxt, prev = points[(i + 1) % count], points[(i - 1) % count]
            else:
                nxt = points[min(i + 1, count - 1)]
                prev = points[max(i - 1, 0)]
            tangent = Vector(nxt) - Vector(prev)
            if tangent.length < 1e-9:
                tangent = Vector((1, 0, 0))
            tangent.normalize()
            side = tangent.cross(Vector((0, 1, 0)))
            if side.length < 1e-9:
                side = Vector((1, 0, 0))
            side.normalize()
            up = tangent.cross(side)
            centre = Vector(point)
            half_w = widths[i] if isinstance(widths, (list, tuple)) else widths
            rings.append([tuple(centre + side * (sa * half_w) + up * (sb * half_d))
                          for sa, sb in ((1, 1), (-1, 1), (-1, -1), (1, -1))])
        return rings

    for sx in (-1, 1):
        path, widths = [], []
        for i in range(segs):
            t = 2 * math.pi * i / segs
            u, v = lens_point(t)
            x = sx * (lens_cx + u)
            path.append((x, frame_y(x), lens_cz + v))
            top = max(0.0, math.sin(t)) ** 2
            widths.append((section + (top_section - section) * top) / 2)
        part_obj.tube(key + 'rim%d' % sx, rings_for(path, widths, depth / 2, True),
                      group, M=M, closed=True, caps=False)

        # temple: a short end piece at the outer rim, round the head's front
        # corner, then straight back over the ear
        hinge_z = lens_cz + 0.40 * az
        hinge_x = rim_x(0.40, True)
        ear_z = h0 + 0.515 * hh
        ear_y = b - r
        ear_x = a + clear
        rr = r + clear
        points = [(sx * hinge_x, frame_y(hinge_x), hinge_z)]
        for deg in spec.get('temple_arc', (45.0, 90.0)):
            theta = math.radians(deg)
            points.append((sx * (a - r + rr * math.sin(theta)),
                           (b - r) + rr * math.cos(theta),
                           hinge_z + (ear_z - hinge_z) * deg / 90.0))
        points[-1] = (sx * ear_x, ear_y, ear_z)
        if temple_back > 0:
            points.append((sx * ear_x, ear_y - temple_back * k, ear_z - 0.3))
        part_obj.tube(key + 'temple%d' % sx,
                      rings_for(points, temple_section / 2, temple_section / 2, False),
                      group, M=M, closed=False, caps=True)

        if spec.get('pads'):
            # nose pads: a short arm from the inner rim back towards the nose,
            # ending in a small upright pad (both open tubes, 8 tris each)
            px = rim_x(-0.30, False)
            pz = lens_cz - 0.30 * az
            tip = (sx * max(0.35, px - 0.55), face_y + 0.45, pz - 0.6)
            if spec.get('pad_arm', True):
                part_obj.tube(key + 'padarm%d' % sx,
                              rings_for([(sx * px, frame_y(px) - depth / 2, pz), tip],
                                        0.16, 0.16, False),
                              'glasses-pad', M=M, closed=False, caps=False)
            part_obj.tube(key + 'pad%d' % sx,
                          rings_for([(tip[0], tip[1], tip[2] - 0.75),
                                     (tip[0], tip[1], tip[2] + 0.45)],
                                    0.18, 0.30, False),
                          'glasses-pad', M=M, closed=False, caps=False)

        if spec.get('glint'):
            # a thin diagonal streak inside the upper outer lens corner, well
            # clear of the painted eye; both windings, so it shows from the front
            gx = sx * (lens_cx + 0.60 * ax)
            gz = lens_cz + 0.50 * az
            gy = frame_y(abs(gx)) - depth / 2 + 0.05
            du, dv = 0.28, 0.80 * k
            quad = [(gx - sx * (du + 0.30), gy, gz - dv),
                    (gx + sx * (du - 0.30), gy, gz - dv),
                    (gx + sx * (du + 0.30), gy, gz + dv),
                    (gx - sx * (du - 0.30), gy, gz + dv)]
            part_obj.mesh(key + 'glint%d' % sx, quad + quad, [(0, 1, 2, 3), (7, 6, 5, 4)],
                          'glint', M=M)

    style = spec.get('bridge', 'arch')
    bz_frac = spec.get('bridge_z', 0.30)
    bx = rim_x(bz_frac, False) + 0.05
    bz = lens_cz + bz_frac * az
    by = centre_y
    if style == 'saddle':
        bh = max(section, top_section) / 2 * 1.15
        part_obj.tube(key + 'bridge',
                      rings_for([(-bx, by, bz), (0.0, by, bz + 0.25), (bx, by, bz)],
                                bh, depth / 2, False),
                      group, M=M, closed=False, caps=False)
    else:
        arch = spec.get('arch', 0.9) * k
        if spec.get('bridge_points', 4) == 3:
            bridge = [(-bx, by, bz), (0.0, by, bz + arch), (bx, by, bz)]
        else:
            bridge = [(-bx, by, bz), (-bx * 0.45, by, bz + arch),
                      (bx * 0.45, by, bz + arch), (bx, by, bz)]
        part_obj.tube(key + 'bridge', rings_for(bridge, section / 2, depth / 2 * 0.8, False),
                      group, M=M, closed=False, caps=False)
    if spec.get('double_bridge'):
        tz_frac = 0.82
        tx = rim_x(tz_frac, False) + 0.05
        part_obj.tube(key + 'topbar',
                      rings_for([(-tx, by, lens_cz + tz_frac * az),
                                 (tx, by, lens_cz + tz_frac * az)],
                                section / 2 * 0.9, depth / 2 * 0.8, False),
                      group, M=M, closed=False, caps=False)
