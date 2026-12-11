"""Undercut: shaved, skin-toned sides and back under a long block of hair that overhangs them.

Two layers. The sides and the nape are a very thin shell (channel `shade`, tone `v2`: the hair colour mixed into
the wearer's skin, so a dark head shows a dark shadow and a blond one a pale one; 0.35 cm off the skull), from the
nape up to the temples: the shaved part, always shown.
Above it a separate heavy block 3.4 cm off the skull starts at the same line and rises into a long
top with a lock hanging forward over the brow; its underside is a flat ledge, so the step from
the shaved sides to the block is obvious from the room camera. The bevels are concentric with the
head's own (9.5 head units vertical, 8.5 on top). The block is `hair-crown`, the forward lock
`hair-crown` too (a cap hides it, it must not poke through the cap); the shaved shell is untagged, so a cap keeps it. Channel `main` is the hair.
"""

from lib.hairshell import Skull, dome, loaf

META = dict(
    id='undercut', name='Undercut', category='hair', tags=['short', 'undercut', 'swept'],
    author='room310', licence='CC0-1.0', layer=1,
    channels={'main': dict(label='Hair', default='#261d18', family='hair'),
              'shade': dict(label='Shaved sides', default='#e8b592', family='skin')},
)

# the block's lower edge: lower over the forehead, high at the sides where the shave begins
EDGE = [(0, 0.815), (30, 0.812), (46, 0.800), (56, 0.785), (66, 0.775),
        (90, 0.770), (110, 0.762), (140, 0.752), (180, 0.745)]
# the bottom of the shaved sides and back
LOW = [(55, 0.740), (65, 0.650), (75, 0.570), (90, 0.500), (110, 0.390),
       (140, 0.295), (165, 0.260), (180, 0.250)]
RINGS = (0.0, 0.14, 0.30, 0.48, 0.66, 0.81, 0.92, 0.985)


def build(ctx):
    S = Skull(ctx)
    u, h1, M = S.u, S.h1, ctx.M_head
    hair = ctx.channel('main')
    skin = 'ch:shade:v2'
    crown = ctx.part('head', tag='hair-crown')
    fringe = ctx.part('head', tag='hair-crown')   # the front lock hides under a cap too, it must not poke through it
    shell = ctx.part('head')
    gap_thin, gap_top = 0.35, 3.2
    z_top = h1 + 4.4 * u
    n = 20

    # the shaved shell, one skin-coloured surface from the nape to the block's edge
    d0, na, rows = 55.0, 20, (0.0, 1.0)
    verts, faces = [], []
    for k in range(na + 1):
        signed = d0 + (360.0 - 2 * d0) * k / na
        s = signed if signed <= 180.0 else signed - 360.0
        th = S.th(signed)
        zb, zt = S.table(LOW, abs(s)), S.table(EDGE, abs(s))
        for r in rows:
            z = zb + (zt - zb) * r
            x, y = S.surf(th, z, gap_thin)
            verts.append((x, y, z))
    for k in range(na):
        faces.append((k * 2, (k + 1) * 2, (k + 1) * 2 + 1, k * 2 + 1))
    shell.mesh('shaved', verts, faces, skin, M=M)

    # the top block
    dome(crown, 'block', hair, M, S, lambda a: S.table(EDGE, abs(a)), z_top, gap=gap_top,
         taper=2.4, n=n, rings=RINGS)

    # the flat underside of the block, from the shaved shell out to the block's edge
    verts, faces = [], []
    for k in range(na + 1):
        signed = d0 + (360.0 - 2 * d0) * k / na
        s = signed if signed <= 180.0 else signed - 360.0
        th = S.th(signed)
        z = S.table(EDGE, abs(s))
        xa, ya = S.surf(th, z, gap_thin)
        xb, yb = S.surf(th, z, gap_top)
        verts.append((xa, ya, z))
        verts.append((xb, yb, z))
    for k in range(na):
        faces.append((2 * k, 2 * k + 2, 2 * k + 3, 2 * k + 1))
    crown.mesh('ledge', verts, faces, ctx.channel('main', 'd1'), M=M)

    # a long lock of the top hanging forward over the brow
    lock = [(8.0 * u, h1 + 3.8 * u, h1 + 0.6 * u, 10.0 * u),
            (15.0 * u, h1 + 3.4 * u, h1 - 0.8 * u, 10.4 * u),
            (19.6 * u, h1 + 1.6 * u, h1 - 3.4 * u, 9.6 * u),
            (20.6 * u, h1 - 1.2 * u, h1 - 4.2 * u, 7.6 * u)]
    loaf(fringe, 'lock', hair, M, lock, sides=8)
