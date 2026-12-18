"""Short hair parted in the middle: a close cap, a dark parting groove, two swept locks and soft clumps.

Wrapped from `hair_short_midpart` of the legacy export, shared by Elia and Francesco: the cap follows a short
hairline, a thin dark groove runs up the centre line, and on each side a swept lock falls from the parting
to the temple. Option `style` selects their two parameter sets: `elia` has a fuller, higher crown and
shorter swept locks (a wide V of forehead); `francesco` is flatter and neater with longer, heavier locks (a
narrow V above the glasses). Channels: `main` is the hair, `part` the dark groove. The cap, the groove and
the crown clumps are the `hair-crown` sub-mesh, the swept locks the `hair-fringe` sub-mesh.
"""

import math

from mathutils import Vector
from mathutils.bvhtree import BVHTree

from lib.hair import hair_dome
from lib.legacy_tess import fixed_diagonal

META = dict(
    id='short-middle-part', name='Short middle part', category='hair',
    tags=['short', 'middle-part', 'split'],
    author='room310', licence='CC0-1.0', legacy=True, layer=1,
    options={'style': ['elia', 'francesco']},
    channels={
        'main': dict(label='Hair', default='#2c201b', family='hair'),
        'part': dict(label='Parting', default='#211814', family='hair'),
    },
)

STYLES = {
    'elia': dict(
        top=3.6, taper=2.2, crown_count=3,
        edge=[(0, 0.960), (22.5, 0.890), (45, 0.790), (67.5, 0.660),
              (90, 0.630), (105, 0.610), (120, 0.430), (140, 0.250),
              (160, 0.190), (180, 0.180)],
        fringe=[(0.035, 0.990, 0.45, 0.775, 5.0, 4.0, 3.8, 1.6)],
        clumps=[
            # crown, either side of the parting: soft volume
            (0.22, 0.22, 1.020, 4.6, 1.10, 1.00, 0.62, 14),
            (0.27, -0.12, 1.015, 4.8, 1.10, 1.00, 0.60, -10),
            (0.20, -0.40, 0.960, 4.6, 1.10, 0.85, 0.65, 6),
            # short sideburns in front of the ears
            (0.49, 0.12, 0.610, 3.0, 0.40, 0.80, 1.00, 0),
            # back: soft clumps on the cap, close to the head; the cap itself carries the short hair to the nape
            (0.28, -0.52, 0.680, 4.0, 1.10, 0.55, 0.85, 10),
            (0.00, -0.53, 0.700, 4.2, 1.20, 0.55, 0.85, 0),
            (0.20, -0.50, 0.450, 3.8, 1.15, 0.45, 0.80, -6),
        ],
    ),
    'francesco': dict(
        top=2.4, taper=2.0, crown_count=2,
        edge=[(0, 0.920), (22.5, 0.860), (45, 0.770), (67.5, 0.650),
              (90, 0.620), (105, 0.600), (120, 0.420), (140, 0.250),
              (160, 0.205), (180, 0.200)],
        fringe=[(0.03, 0.935, 0.48, 0.735, 6.6, 4.6, 3.4, 0.9)],
        clumps=[
            # crown, either side of the parting, kept low
            (0.24, 0.20, 0.995, 4.2, 1.15, 1.00, 0.50, 10),
            (0.28, -0.16, 0.990, 4.4, 1.10, 1.00, 0.50, -8),
            # short sideburns in front of the ears
            (0.49, 0.12, 0.600, 3.0, 0.40, 0.80, 1.00, 0),
            # back: flat clumps break up the cap so it reads as hair, not a hat, all close to the head
            (0.24, -0.50, 0.720, 4.0, 1.10, 0.50, 0.85, 0),
            (0.00, -0.51, 0.520, 4.0, 1.20, 0.48, 0.85, 0),
            (0.30, -0.48, 0.420, 3.6, 1.10, 0.45, 0.80, 8),
        ],
    ),
}

PART_W = 2.4
PART_BACK = -0.22


def build(ctx, style='elia'):
    params = STYLES[style]
    hw, hd, h0, hh, h1, shh = ctx.hw, ctx.hd, ctx.h0, ctx.hh, ctx.h1, ctx.shh
    M = ctx.M_head
    u = shh
    c = ctx.channel('main')
    c_d = ctx.channel('part')
    crown = ctx.part('head', tag='hair-crown')
    fringe_part = ctx.part('head', tag='hair-fringe')
    head = ctx.part('head')

    edge = params['edge']
    hair_dome(crown, 'h', M, c, ctx.geo, top=params['top'], taper=params['taper'],
              rings=(0.0, 0.18, 0.36, 0.54, 0.70, 0.83, 0.93, 0.99),
              sides=20, edge=edge, grow=0.0)
    Mi = M.inverted()
    dome = [[Mi @ v.co for v in f.verts] for f in crown.last_faces]
    pts = [tuple(v) for f in dome for v in f]
    polys, k = [], 0
    for f in dome:
        polys.append(tuple(range(k, k + len(f))))
        k += len(f)
    tree = BVHTree.FromPolygons(pts, polys)

    def front_y(x, z):
        hit = tree.ray_cast(Vector((x, hd, z)), Vector((0, -1, 0)))
        return None if hit[0] is None else hit[0].y

    def top_z(x, y):
        hit = tree.ray_cast(Vector((x, y, h1 + 30 * u)), Vector((0, 0, -1)))
        return None if hit[0] is None else hit[0].z

    # The parting: up the front of the cap, then back over the crown. Each point is dropped onto the real
    # cap surface and lifted a hair's width.
    path = []
    for j in range(5):
        z = h0 + hh * (edge[0][1] + 0.01) + (h1 - 5 * u - h0 - hh * (edge[0][1] + 0.01)) * j / 4
        path.append(('f', z))
    for j in range(7):
        y = hd * 0.40 + (hd * PART_BACK - hd * 0.40) * j / 6
        path.append(('t', y))
    verts, faces = [], []
    for kind, v in path:
        row = []
        for x in (-PART_W * u / 2, PART_W * u / 2):
            if kind == 'f':
                y = front_y(x, v)
                row.append(None if y is None or y < hd * 0.2 else (x, y + 0.3 * u, v))
            else:
                z = top_z(x, v)
                row.append(None if z is None else (x, v, z + 0.3 * u))
        if None in row:
            continue
        verts.extend(row)
    for j in range(len(verts) // 2 - 1):
        a = 2 * j
        faces.append((a, a + 1, a + 3, a + 2))
    crown.mesh('part', verts, faces, c_d, M=M)

    # Swept locks from the parting to the temples, lying on the forehead.
    def lock(target, name, x0, z0, x1, z1, w0, w1, d, bow, sides=6, bands=4):
        dx, dz = x1 - x0, z1 - z0
        ln = math.hypot(dx, dz)
        nx, nz = -dz / ln, dx / ln
        if nz < 0:
            nx, nz = -nx, -nz
        ring = []
        for b in range(bands + 1):
            t = b / bands
            cx = x0 + dx * t + nx * bow * math.sin(math.pi * t)
            cz = z0 + dz * t + nz * bow * math.sin(math.pi * t)
            ys = front_y(cx, cz)
            if ys is None or ys < hd * 0.2:
                ys = hd / 2 + 1.0 * u
            cy = ys + 0.05 * d
            rx = 0.5 * (w0 + (w1 - w0) * t)
            ry = 0.5 * d * (1.0 - 0.25 * t)
            ring.append([(cx + nx * rx * math.cos(a), cy + ry * math.sin(a),
                          cz + nz * rx * math.cos(a))
                         for a in (2 * math.pi * i / sides + 0.3 for i in range(sides))])
        verts = [v for r in ring for v in r]
        faces = []
        for b in range(bands):
            for i in range(sides):
                i1 = (i + 1) % sides
                faces.append((b * sides + i, b * sides + i1,
                              (b + 1) * sides + i1, (b + 1) * sides + i))
        verts.append((x0 - dx / ln * w0 * 0.3, ring[0][0][1], z0 - dz / ln * w0 * 0.3))
        verts.append((x1 + dx / ln * w1 * 0.4, ring[-1][0][1] - 0.2 * d,
                      z1 + dz / ln * w1 * 0.4))
        s0, s1 = len(verts) - 2, len(verts) - 1
        for i in range(sides):
            faces.append((s0, (i + 1) % sides, i))
            faces.append((s1, bands * sides + i, bands * sides + (i + 1) % sides))
        target.mesh(name, verts, faces, c, M=M)

    for i, (xa, za, xb, zb, wa, wb, d, bow) in enumerate(params['fringe']):
        for sx in (-1, 1):
            lock(fringe_part, 'sw%d_%d' % (i, sx), sx * hw * xa, h0 + hh * za,
                 sx * hw * xb, h0 + hh * zb, wa * u, wb * u, d * u, bow * u)

    for i, (fx, fy, fz, r, scx, scy, scz, rot) in enumerate(params['clumps']):
        target = crown if i < params['crown_count'] else head
        for sx in ((1,) if fx == 0 else (-1, 1)):
            target.lump('cl%d_%d' % (i, sx), (sx * hw * fx, hd * fy, h0 + hh * fz),
                        r * u, c, M=M, scale=(scx, scy, scz), rot=math.radians(rot * sx))
    fixed_diagonal(ctx)
