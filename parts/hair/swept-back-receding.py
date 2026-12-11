"""Swept-back hair with a receding hairline: a side shell, a low nape, two temple tufts and a crown.

The crown is a hollow cap tagged `hair-crown`, so a hat can sit on it; its front edge sits high on
the skull, leaving the forehead bare (the receding hairline), while the sides and the nape keep a
short shell. Two small tufts stand proud at the temples. Channel `main` is the hair colour.
"""

from lib.hair import hair_dome

META = dict(
    id='swept-back-receding', name='Swept back, receding', category='hair', tags=['short', 'swept', 'receding'],
    author='room310', licence='CC0-1.0', layer=1,
    channels={'main': dict(label='Hair', default='#1d1612', family='hair')},
)


def build(ctx):
    hw, hd, h0, hh, h1, shh = ctx.hw, ctx.hd, ctx.h0, ctx.hh, ctx.h1, ctx.shh
    M = ctx.M_head
    c = ctx.channel('main')
    geo = ctx.geo
    shell = ctx.part('head')
    crown = ctx.part('head', tag='hair-crown')
    o = 1.6
    # sides and the back of the skull, open over the face
    side_cut = ((-hw / 2 + 5 * shh, hd * 0.10, h0 - 10), (hw / 2 - 5 * shh, hd, h1 + 10))
    shell.box('shell', (-hw / 2 - o, -hd / 2 - o, h0 + hh * 0.48), (hw / 2 + o, hd / 2 + o, h1 - 4 * shh),
              c, M=M, rv=10.5 * shh, rb=3 * shh, seg=1, cuts=[side_cut])
    # the nape, lower than the sides, so the ears stay free
    shell.box('nape', (-hw / 2 + 7 * shh, -hd / 2 - o + 0.2, h0 + hh * 0.34),
              (hw / 2 - 7 * shh, -hd * 0.14, h0 + hh * 0.52), c, M=M, rv=2.2, rb=1.6, seg=1)
    # the crown: a hollow cap with the hairline high over the forehead (receding) and a short
    # temple point each side, which is the two tufts; lower again at the sides and the nape
    edge = [(0, 0.92), (20, 0.91), (40, 0.85), (50, 0.73), (58, 0.57), (66, 0.65), (76, 0.64),
            (90, 0.62), (112.5, 0.44), (135, 0.32), (157.5, 0.18), (180, 0.12)]
    hair_dome(crown, 'crown', M, c, geo, top=2.4, rings=(0.0, 0.36, 0.64, 0.85), taper=2.6, edge=edge, sides=16)
