"""Afro: one big round cloud of hair standing well off the head all the way round.

A single ellipsoid, 10 cm off the skull at the sides and rising 11 cm over the crown, with the hairline at the
brow and the nape, so the head reads as a ball of hair from every direction: the widest silhouette in the set. The
ball is `hair-crown` (a cap hides it); its lowest row round the ears and nape is always shown.
Channel `main` is the hair.
"""

import math

from lib.hairshell import Skull

META = dict(
    id='afro', name='Afro', category='hair', tags=['round', 'afro', 'big', 'curly'],
    author='room310', licence='CC0-1.0', layer=1,
    channels={'main': dict(label='Hair', default='#2c211b', family='hair')},
)

# hairline height (fraction of the head) by |azimuth|: at the brow in front, round the ears, low at the nape
EDGE = [(0, 0.800), (30, 0.796), (46, 0.770), (58, 0.680), (72, 0.590),
        (90, 0.520), (115, 0.440), (150, 0.380), (180, 0.360)]
N = 20


def build(ctx):
    S = Skull(ctx)
    u, h0, hh, h1, M = S.u, S.h0, S.hh, S.h1, ctx.M_head
    hair = ctx.channel('main')
    crown = ctx.part('head', tag='hair-crown')

    ax, ay = S.hw / 2 + 10.0, S.hd / 2 + 8.5
    zc = h0 + 0.52 * hh
    z_top = h1 + 11.0 * u
    rz = z_top - zc
    # rows from the hairline up the ellipsoid: the polar angle of each row, bottom to top
    rows = (0.0, 0.1, 0.24, 0.40, 0.56, 0.72, 0.86, 0.96, 1.0)
    verts_by = []
    for j in range(N):
        signed = (360.0 * j / N + 180.0) % 360.0 - 180.0
        th = S.th(signed)
        z0 = S.table(EDGE, abs(signed))
        col = []
        for f in rows:
            z = z0 + (z_top - z0) * f
            k = math.sqrt(max(0.0, 1.0 - ((z - zc) / rz) ** 2))
            col.append((ax * k * math.cos(th), ay * k * math.sin(th), z))
        verts_by.append(col)
    nr = len(rows)

    def mesh(target, name, group, r0, r1):
        verts, faces = [], []
        for j in range(N):
            for r in range(r0, r1 + 1):
                verts.append(verts_by[j][r])
        m = r1 - r0 + 1
        for j in range(N):
            j1 = (j + 1) % N
            for r in range(m - 1):
                faces.append((j * m + r, j1 * m + r, j1 * m + r + 1, j * m + r + 1))
        if r1 == nr - 1:
            verts.append((0.0, 0.0, z_top))
            pole = len(verts) - 1
            for j in range(N):
                j1 = (j + 1) % N
                faces.append((j * m + m - 1, j1 * m + m - 1, pole))
        target.mesh(name, verts, faces, group, M=M)

    # the lowest row hangs round the ears and the nape and stays when a cap hides the cloud
    mesh(ctx.part('head'), 'rim', hair, 0, 1)
    mesh(crown, 'cloud', hair, 1, nr - 1)
