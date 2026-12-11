"""Ribbons that hug the head: the shared surface of the stubble, chin strap, mutton chops and full beard.

Runs inside Blender (it only uses `Part.mesh`). A ribbon is a thin skin laid on the front half of the
head box. It is described in two numbers:

* `u`, the distance in cm along the outline of the head from the middle of the face: 0 is the centre
  of the front, `+u` is the person's left (+x), 9.3 is the start of the corner, 27.4 the end of the
  corner (the side wall begins) and about 34.8 the side of the head. Measured on the unbent outline,
  so the same `u` is the same place at every height.
* `z`, the height above the chin plane (`h0`) in cm. The head's lower edge is rounded (the jaw bevel),
  so the head surface moves in as it nears z = 0: `jaw_inset()` is that curve, the same two-segment
  arc the head part has, so a ribbon with `fill=0` lies on the skin with no gap and no sink.

`fill(u)` (0..1) pushes the lower part of the skin out of the bevel toward the vertical front: 0 hugs
the jaw, 1 is a straight wall that hangs from the front plane (a full beard). Below z = 0 the skin hangs
straight down at the inset it had at z = 0, so a beard that hangs under the chin is a curtain in front of the
neck.
"""

import math

S = math.sqrt(0.5)


def jaw_inset(ctx, z):
    """How far the head surface is inside its own side wall at height `z` (cm above `h0`), standard jaw."""
    rb = ctx.jaw * ctx.shh
    if z >= rb:
        return 0.0
    if z <= 0.0:
        return rb
    k = (1.0 - S) * rb
    if z <= k:
        return rb + (k - rb) * z / k
    return k * (rb - z) / (rb - k)


def _slope(ctx, z):
    """|d inset / d z| of the jaw bevel at `z`."""
    rb = ctx.jaw * ctx.shh
    k = (1.0 - S) * rb
    if z <= 0.0 or z >= rb:
        return 0.0
    return (rb - k) / k if z <= k else k / (rb - k)


def _outline(ctx, inset):
    """Half outline (+x half) of the head at an inset: vertices from the front centre to the side."""
    a = ctx.hw / 2 - inset
    b = ctx.hd / 2 - inset
    r = max(9.5 * ctx.shh - inset, 0.3)
    cx, cy = a - r, b - r
    return [(0.0, b), (cx, b), (cx + r * S, cy + r * S), (a, cy), (a, 0.0)]


_NORMALS = None


def _norm(x, y):
    n = math.hypot(x, y)
    return (x / n, y / n)


def _vertex_normals():
    """Outward normals at the five outline vertices (the two arc chords meet at 22.5 and 67.5 degrees)."""
    seg = [(0.0, 1.0), _norm(0.2929, 0.7071), _norm(0.7071, 0.2929), (1.0, 0.0)]
    out = [(0.0, 1.0)]
    for k in range(1, 4):
        out.append(_norm(seg[k - 1][0] + seg[k][0], seg[k - 1][1] + seg[k][1]))
    out.append((1.0, 0.0))
    return out


def lengths(ctx):
    """Cumulative `u` of the outline vertices (inset 0)."""
    pts = _outline(ctx, 0.0)
    cum = [0.0]
    for p, q in zip(pts, pts[1:]):
        cum.append(cum[-1] + math.hypot(q[0] - p[0], q[1] - p[1]))
    return cum


def surface_point(ctx, inset, u, off):
    """(x, y) at outline position `u` (signed, +x positive) for a head inset, pushed `off` cm outward."""
    cum = lengths(ctx)
    au = min(abs(u), cum[-1] - 1e-6)
    k = 0
    while k < len(cum) - 2 and au > cum[k + 1]:
        k += 1
    t = (au - cum[k]) / (cum[k + 1] - cum[k])
    pts = _outline(ctx, inset)
    nrm = _vertex_normals()
    x = pts[k][0] + (pts[k + 1][0] - pts[k][0]) * t
    y = pts[k][1] + (pts[k + 1][1] - pts[k][1]) * t
    nx = nrm[k][0] + (nrm[k + 1][0] - nrm[k][0]) * t
    ny = nrm[k][1] + (nrm[k + 1][1] - nrm[k][1]) * t
    nl = math.hypot(nx, ny)
    x += nx / nl * off
    y += ny / nl * off
    return (x if u >= 0 else -x, y)


def columns(ctx, u0, u1, step=1.4):
    """Column positions from u0 to u1 (either order), a uniform grid plus the corner chords' own `u`."""
    lo, hi = sorted((u0, u1))
    cum = lengths(ctx)
    pts = set()
    n = max(1, int(math.ceil((hi - lo) / step)))
    for i in range(n + 1):
        pts.add(round(lo + (hi - lo) * i / n, 4))
    for c in cum[1:-1]:
        for s in (c, -c):
            if lo + 0.3 < s < hi - 0.3:
                pts.add(round(s, 4))
    return sorted(pts, reverse=True)


def smooth(t):
    t = min(1.0, max(0.0, t))
    return t * t * (3.0 - 2.0 * t)


def ribbon(ctx, name, us, lo, hi, segs, fill=None, tag=None, snap=False):
    """Lay a ribbon on the head.

    `us` are the column positions (descending), `lo(u)` / `hi(u)` the bottom and top height of the ribbon
    at each, `segs` the rows from bottom to top as tuples `(v0, off0, v1, off1, group, nsub)`: `v` runs 0 at the
    bottom edge to 1 at the top edge, `off` is how far the skin is outside the head (cm, can be negative to
    tuck an edge into the head), `group` the material and `nsub` how many quads the row is cut into. Rows
    share their end points. One mesh is written per material. With `snap`, every row that is not flat is also cut
    at the two heights where the jaw bevel bends, so the skin follows it instead of cutting the corner.
    """
    fill = fill or (lambda u: 0.0)
    meshes = {}
    index = {}
    rb = ctx.jaw * ctx.shh
    bends = (rb * (1.0 - S), rb)

    def shared(group, point):
        """One vertex per place and material, so rows and columns share corners (smaller files)."""
        verts = meshes[group][0]
        key = (group, round(point[0], 3), round(point[1], 3), round(point[2], 3))
        if key not in index:
            index[key] = len(verts)
            verts.append(point)
        return index[key]

    def vertex(u, z, off):
        f = 1.0 - fill(u)
        zi = max(z, 0.0)
        inset = jaw_inset(ctx, zi) * f
        slope = _slope(ctx, zi) * f
        off_h = off * math.sqrt(1.0 + slope * slope)
        x, y = surface_point(ctx, inset, u, off_h)
        return (x, y, ctx.h0 + z)

    def levels(u, v0, v1, nsub):
        """Heights (and v) of the rows of one segment at a column; the same count at every column."""
        a, b = lo(u) + v0 * (hi(u) - lo(u)), lo(u) + v1 * (hi(u) - lo(u))
        if snap and v1 > v0:
            zs = [a] + [min(max(z, a), b) for z in bends] + [b]
        else:
            zs = [a + (b - a) * i / nsub for i in range(nsub + 1)]
        return zs

    for u, un in zip(us, us[1:]):
        if (hi(u) - lo(u)) < 0.05 and (hi(un) - lo(un)) < 0.05:
            continue
        for (v0, o0, v1, o1, group, nsub) in segs:
            _, faces = meshes.setdefault(group, ([], []))
            zp, zq = levels(u, v0, v1, nsub), levels(un, v0, v1, nsub)
            for i in range(len(zp) - 1):
                def off_at(c, z):
                    span = hi(c) - lo(c)
                    v = (z - lo(c)) / span if span > 1e-6 else v0
                    t = 0.0 if v1 == v0 else min(1.0, max(0.0, (v - v0) / (v1 - v0)))
                    return o0 + (o1 - o0) * t
                if v0 == v1:      # a lip: same height, the offset moves
                    pa, pb = vertex(u, zp[0], o0), vertex(u, zp[0], o1)
                    qa, qb = vertex(un, zq[0], o0), vertex(un, zq[0], o1)
                else:
                    pa, pb = vertex(u, zp[i], off_at(u, zp[i])), vertex(u, zp[i + 1], off_at(u, zp[i + 1]))
                    qa, qb = vertex(un, zq[i], off_at(un, zq[i])), vertex(un, zq[i + 1], off_at(un, zq[i + 1]))
                quad = [shared(group, pa), shared(group, qa), shared(group, qb), shared(group, pb)]
                uniq = []
                for k in quad:
                    if k not in uniq:
                        uniq.append(k)
                if len(uniq) == 4:
                    faces.append(tuple(quad))
                elif len(uniq) == 3:
                    faces.append(tuple(uniq))
                if v0 == v1:
                    break
    part = ctx.part('head', tag=tag) if tag else ctx.part('head')
    for k, (group, (verts, faces)) in enumerate(sorted(meshes.items())):
        if faces:
            part.mesh('%s-%d' % (name, k), verts, faces, group, M=ctx.M_head)


def dots(ctx, name, cells, size, off, group, fill=None, tag=None):
    """Small square patches on the ribbon surface, `cells` = [(u, z)], `size` cm on a side, `off` out of the head."""
    fill = fill or (lambda u: 0.0)
    verts, faces = [], []

    def vertex(u, z):
        f = 1.0 - fill(u)
        zi = max(z, 0.0)
        inset = jaw_inset(ctx, zi) * f
        slope = _slope(ctx, zi) * f
        x, y = surface_point(ctx, inset, u, off * math.sqrt(1.0 + slope * slope))
        return (x, y, ctx.h0 + z)

    h = size / 2.0
    for u, z in cells:
        base = len(verts)
        # same winding as `ribbon`: lower left, lower right (toward -x), upper right, upper left
        verts.extend([vertex(u + h, z - h), vertex(u - h, z - h), vertex(u - h, z + h), vertex(u + h, z + h)])
        faces.append((base, base + 1, base + 2, base + 3))
    if faces:
        part = ctx.part('head', tag=tag) if tag else ctx.part('head')
        part.mesh(name, verts, faces, group, M=ctx.M_head)
