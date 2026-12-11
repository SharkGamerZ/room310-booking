"""Long straight hair: one smooth sheet down the back and slim wavy locks at the sides.

Deprecated 2026-12-11: it has no crown of its own (the bandana covers the top), so worn alone the head is bald on top.
Use `long-sleek` instead; this part stays for the looks that already wear it (Marco, with the bandana).

Wrapped from the hair half of `hair_marco` of the legacy export, body unchanged. The bandana is a
separate part (`headband/bandana-tied`): the hair starts under its edge, a closed rounded tube hangs
from under the bandana to the middle of the back with an uneven hem, and three locks per side frame
the face without covering either eye from the room camera. Channel `main` is the hair.
"""

import math

from lib.legacy_tess import fixed_diagonal

META = dict(
    id='long-straight', name='Long straight hair', category='hair',
    tags=['long', 'straight', 'legacy'],
    author='room310', licence='CC0-1.0', legacy=True, layer=1, deprecated=True,
    channels={'main': dict(label='Hair', default='#6b4e33', family='hair')},
)


def build(ctx):
    hw, hd, h0, hh, shh = ctx.hw, ctx.hd, ctx.h0, ctx.hh, ctx.shh
    u = shh
    M = ctx.M_head
    p = ctx.part('head')
    c = ctx.channel('main')

    def lock(name, x, y, z_top, z_bot, w_top, w_bot, d_top, d_bot,
             bend_x=0.0, bend_y=0.0, wig=0.0, sides=5, bands=4):
        """A smooth tapered lock: an elliptical tube that narrows to a soft
        point, leaning and curling slightly on the way down, so the long hair
        reads as wavy strands instead of a flat curtain."""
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
        verts.append((x + bend_x * math.sin(math.pi), y + bend_y,
                      z_bot - w_bot * 0.35))
        base = bands * sides
        for i in range(sides):
            faces.append((tip, base + (i + 1) % sides, base + i))
        p.mesh(name, verts, faces, c, M=M)

    # The two short tails of the bandana knot, in the hair colour as in the
    # legacy mesh (the knot itself is cloth and lives in `headband/bandana-tied`).
    hem_back = h0 + hh * 0.35
    kz = hem_back + 1.0 * u
    ky = -hd / 2 - 4.6 * u
    for sx in (-1, 1):
        lock('tail%d' % sx, sx * 1.4 * u, ky - 0.3 * u, kz - 0.6 * u, kz - 10.5 * u,
             2.8 * u, 1.6 * u, 0.9 * u, 0.6 * u, bend_x=sx * 1.6 * u,
             bend_y=0.5 * u, sides=4, bands=3)

    # Back: one continuous sheet of hair. A closed rounded tube hangs from
    # under the bandana to the middle of the back; its hem dips into four soft
    # scallops of uneven depth. No gap can open between strands.
    bottom = h0 - hh * 0.455
    sheet_z = (h0 + hh * 0.56, h0 + hh * 0.30, h0 + hh * 0.04,
               h0 - hh * 0.16, h0 - hh * 0.32, bottom)
    sheet_a = (hw * 0.44, hw * 0.50, hw * 0.55, hw * 0.56, hw * 0.52, hw * 0.44)
    sheet_b = (3.2 * u, 3.7 * u, 4.2 * u, 4.3 * u, 3.9 * u, 3.4 * u)
    sheet_y = (-hd / 2 - 0.5 * u, -hd / 2 + 0.4 * u, -hd / 2 + 2.4 * u,
               -hd / 2 + 4.8 * u, -hd / 2 + 6.4 * u, -hd / 2 + 7.4 * u)
    nsides = 24
    verts, faces = [], []
    for band, (z, ax, by, cy) in enumerate(zip(sheet_z, sheet_a, sheet_b, sheet_y)):
        for i in range(nsides):
            a = 2 * math.pi * i / nsides
            x = ax * math.cos(a)
            y = cy + by * math.sin(a)
            zz = z
            if band == len(sheet_z) - 1:
                lobe = abs(math.cos(math.pi * 4.0 * x / ax))
                side = math.cos(math.pi * x / ax)
                zz = z - (1.2 + 2.6 * lobe + 0.8 * side) * u
            verts.append((x, y, zz))
    for k in range(len(sheet_z) - 1):
        for i in range(nsides):
            i1 = (i + 1) % nsides
            faces.append(((k + 1) * nsides + i, (k + 1) * nsides + i1,
                          k * nsides + i1, k * nsides + i))
    top = len(verts)
    verts.append((0.0, sheet_y[0], sheet_z[0]))
    for i in range(nsides):
        faces.append((i, (i + 1) % nsides, top))
    base = (len(sheet_z) - 1) * nsides
    bottomv = len(verts)
    verts.append((0.0, sheet_y[-1], sheet_z[-1] - 4.8 * u))
    for i in range(nsides):
        faces.append((base + i, bottomv, base + (i + 1) % nsides))
    p.mesh('back', verts, faces, c, M=M)

    # Sides: a broad lock behind the ear joining the sheet to the shoulder, a
    # wavy lock just outside it at the cheek, and a slim strand at the very
    # edge of the face panel that reaches the chest. The face stays open.
    for sx in (-1, 1):
        lock('corner%d' % sx, sx * (hw / 2 + 1.4), -hd * 0.30,
             h0 + hh * 0.47, h0 - hh * 0.40,
             5.2, 4.0, 3.0, 2.6,
             bend_x=-0.6 * sx, bend_y=2.4, wig=1.1)
        lock('side%d' % sx, sx * (hw / 2 + 2.4), -hd * 0.10,
             h0 + hh * 0.53, h0 - hh * 0.30,
             4.2, 3.0, 2.6, 2.0,
             bend_x=-0.9 * sx, bend_y=1.8, wig=1.4)
        lock('front%d' % sx, sx * (hw / 2 - 1.5), hd * 0.18,
             h0 + hh * 0.50, h0 - hh * 0.24,
             3.6, 2.0, 1.6, 1.1,
             bend_x=0.3 * sx, bend_y=1.2, wig=0.7, sides=5, bands=3)
    fixed_diagonal(ctx)
