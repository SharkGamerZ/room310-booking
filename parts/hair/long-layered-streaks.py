"""Long layered hair with warm streaks: a cap, one continuous back sheet and side locks.

Wrapped from `hair_chiara` of the legacy export (Chiara's hair). A rounded cap follows the hairline and
drops over the sides, then one closed rounded tube falls from under the crown to just below the shoulders
with a hem of five soft scallops, so the back reads as one auburn mass, never as separate strands. Whole
columns of the sheet take the warmer `accent` tone, a dark strip lies on the crown for the side part, and
behind each ear a panel, a corner lock and a broad accent lock close every gap. Channel `main` is the hair,
`accent` the warmer streak tone, `part` the dark strip of the side part. The cap and the part strip are the `hair-crown` sub-mesh a cap or a
beanie hides. Option `fit`: `scaled` (the reference head, scaled by the assembler) or `chiara` (built on her head).
"""

import math

from lib.fit import rebody
from lib.hair import hair_dome
from lib.legacy_tess import fixed_diagonal

META = dict(
    id='long-layered-streaks', name='Long layered streaks', category='hair',
    tags=['long', 'layered', 'streaks', 'side-part'],
    author='room310', licence='CC0-1.0', legacy=True, layer=1,
    options={'fit': ['scaled', 'chiara']},
    channels={
        'main': dict(label='Hair', default='#6e3424', family='hair'),
        'accent': dict(label='Streaks', default='#7a3a2a', family='hair'),
        'part': dict(label='Side part', default='#4a2218', family='hair'),
    },
)


CHIARA = dict(height=1.5, build='curvy', legs='average', head='soft')


def build(ctx, fit='scaled'):
    if fit == 'chiara':
        # baked on her own head: the locks carry absolute offsets that a scaled copy of the reference does not keep
        ctx = rebody(ctx, CHIARA)
    hw, hd, h0, hh, h1, shh = ctx.hw, ctx.hd, ctx.h0, ctx.hh, ctx.h1, ctx.shh
    M = ctx.M_head
    p = ctx.part('head')
    crown = ctx.part('head', tag='hair-crown')
    c = ctx.channel('main')
    c_r = ctx.channel('accent')
    c_d = ctx.channel('part')
    key = 'chiara'
    u = shh

    def lock(name, x, y, z_top, z_bot, w_top, w_bot, d_top, d_bot,
             bend_x=0.0, bend_y=0.0, sides=6, bands=4, group=None):
        """A smooth tapered lock: an elliptical tube that narrows to a soft point and bends slightly on
        the way down, so the long hair reads as wavy strands instead of a flat curtain."""
        verts, faces = [], []
        for k in range(bands + 1):
            t = k / bands
            z = z_top + (z_bot - z_top) * t
            cx = x + bend_x * math.sin(math.pi * t)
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
        p.mesh(name, verts, faces, group or c, M=M)

    # The cap's lower edge drops over the sides (the default stops at the ear tops), so it overlaps the
    # side locks and the back sheet: no hard seam line between the crown and the long hair.
    hair_dome(crown, key, M, c, ctx.geo, top=4.0, taper=2.15,
              rings=(0.0, 0.16, 0.32, 0.48, 0.63, 0.76, 0.87, 0.95, 0.99),
              edge=[(0, 0.82), (22.5, 0.80), (45, 0.72), (67.5, 0.54),
                    (90, 0.42), (112.5, 0.36), (135, 0.30), (157.5, 0.20),
                    (180, 0.12)])

    dome_faces = [[M.inverted() @ v.co for v in f.verts] for f in crown.last_faces]

    def part_strip(x, y0, y1, w):
        """A dark, shallow strip lying on the crown. Each vertex is dropped onto the cap mesh just built
        (a ray straight down onto its faces), then lifted a hair's width, so the strip lies on the real
        faceted surface."""
        from mathutils import Vector
        from mathutils.bvhtree import BVHTree
        pts = [tuple(v) for f in dome_faces for v in f]
        polys, k = [], 0
        for f in dome_faces:
            polys.append(tuple(range(k, k + len(f))))
            k += len(f)
        tree = BVHTree.FromPolygons(pts, polys)

        def surface_z(px, py):
            hit = tree.ray_cast(Vector((px, py, h1 + 30 * u)), Vector((0, 0, -1)))
            return None if hit[0] is None else hit[0].z

        segs = 12
        verts, faces = [], []
        for j in range(segs + 1):
            t = j / segs
            y = y0 + (y1 - y0) * t
            za = surface_z(x - w / 2, y)
            zb = surface_z(x + w / 2, y)
            if za is None or zb is None:
                break
            verts.extend([(x - w / 2, y, za + 0.25 * u), (x + w / 2, y, zb + 0.25 * u)])
        for j in range(len(verts) // 2 - 1):
            a = j * 2
            faces.append((a, a + 1, a + 3, a + 2))
        crown.mesh(key + 'part', verts, faces, c_d, M=M)

    part_strip(-hw * 0.14, -hd * 0.24, hd * 0.42, 0.9 * u)

    # Back: one continuous sheet of hair. A closed rounded tube, wide enough at shoulder level to reach
    # past the side locks, hangs from under the cap to just below the shoulders; its hem dips into five
    # soft scallops. (It starts high under the crown, in the cap's own colour, so the cap and the
    # lengths read as one auburn mass from crown to below the shoulders.)
    sheet_z = (h0 + hh * 0.72, h0 + hh * 0.40, h0 + hh * 0.12,
               h0 - hh * 0.05, h0 - hh * 0.20, h0 - hh * 0.34)
    sheet_a = (hw * 0.45, hw * 0.50, hw * 0.54, hw * 0.56, hw * 0.53, hw * 0.47)
    sheet_b = (3.4 * u, 3.8 * u, 4.2 * u, 4.3 * u, 4.0 * u, 3.6 * u)
    sheet_y = (-hd / 2 - 0.4 * u, -hd / 2 - 0.1 * u, -hd / 2 + 0.9 * u,
               -hd / 2 + 2.2 * u, -hd / 2 + 3.2 * u, -hd / 2 + 4.2 * u)
    nsides = 30
    verts, faces = [], []

    # The sheet is two meshes: the base colour, and warm streaks (whole columns of faces, so they run
    # down the hair like strands). A few thin streaks start under the crown; more columns turn warm
    # towards the ends.
    def streak(k, i):
        if k == 0:
            return i in (18, 23)
        if k <= 2:
            return i in (17, 18, 22, 23, 27)
        return i in (16, 17, 18, 20, 22, 23, 25, 27, 28)

    for band, (z, ax, by, cy) in enumerate(zip(sheet_z, sheet_a, sheet_b, sheet_y)):
        for i in range(nsides):
            a = 2 * math.pi * i / nsides
            x = ax * math.cos(a)
            y = cy + by * math.sin(a)
            zz = z
            if band == len(sheet_z) - 1:
                lobe = abs(math.cos(math.pi * 5.0 * x / ax))
                zz = z - 2.8 * u * lobe
            verts.append((x, y, zz))
    faces_r = []
    for k in range(len(sheet_z) - 1):
        for i in range(nsides):
            i1 = (i + 1) % nsides
            (faces_r if streak(k, i) else faces).append(
                ((k + 1) * nsides + i, (k + 1) * nsides + i1,
                 k * nsides + i1, k * nsides + i))
    top = len(verts)
    verts.append((0.0, sheet_y[0], sheet_z[0]))
    for i in range(nsides):
        faces.append((i, (i + 1) % nsides, top))
    base = (len(sheet_z) - 1) * nsides
    bottom = len(verts)
    verts.append((0.0, sheet_y[-1], sheet_z[-1] - 2.8 * u))
    for i in range(nsides):
        (faces_r if streak(len(sheet_z) - 1, i) else faces).append(
            (base + i, bottom, base + (i + 1) % nsides))

    def sub_mesh(name, fs, group):
        used = sorted({i for f in fs for i in f})
        index = {old: new for new, old in enumerate(used)}
        p.mesh(name, [verts[i] for i in used],
               [tuple(index[i] for i in f) for f in fs], group, M=M)

    sub_mesh(key + 'back', faces, c)
    sub_mesh(key + 'backr', faces_r, c_r)

    # Behind each ear a flat hair panel lies on the side of the head, under the locks, so no skin shows
    # through the gaps that open between them as they taper and bend.
    for sx in (-1, 1):
        x0, x1 = sorted((sx * (hw / 2 - 1.0), sx * (hw / 2 + 1.3)))
        p.box(key + 'sidefill%d' % sx, (x0, -hd * 0.42, h0 + hh * 0.04),
              (x1, -hd * 0.02, h0 + hh * 0.72), c, M=M, rv=1.0, rb=1.0, seg=1)

    # Sides: a corner lock that joins the back sheet to the ear lock, the broad lock just behind the ear
    # (one of the warm locks) and a slim strand in front of the shoulder that frames the face.
    for sx in (-1, 1):
        lock(key + 'corner%d' % sx, sx * (hw / 2 + 1.6), -hd * 0.28,
             h0 + hh * 0.66, h0 - hh * 0.28,
             5.4, 2.0, 8.0, 3.0,
             bend_x=-0.4 * sx, bend_y=2.6)
        lock(key + 'side%d' % sx, sx * (hw / 2 + 2.2), -hd * 0.13,
             h0 + hh * 0.62, h0 - hh * 0.24,
             4.2, 1.6, 6.4, 3.0,
             bend_x=-0.8 * sx, bend_y=2.0, group=c_r)
        lock(key + 'front%d' % sx, sx * (hw / 2 - 6.2), hd * 0.10,
             h0 + hh * 0.50, h0 - hh * 0.16,
             2.8, 1.6, 3.6, 2.4,
             bend_x=0.6 * sx, bend_y=8.5, group=c)
    fixed_diagonal(ctx)
