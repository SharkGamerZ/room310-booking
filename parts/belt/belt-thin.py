"""Thin belt: a narrow band round the hips with a small square buckle.

Sits 2.4 cm outside the torso block, over a jacket too (belts and straps are outside the 2.2 cm
jacket band). Channel `main` is the strap; the buckle is one light step of it.
"""

from lib.bands import rrect_band

META = dict(
    id='belt-thin', name='Thin belt', category='belt', tags=['belt', 'thin', 'formal'],
    author='room310', licence='CC0-1.0', layer=3,
    channels={'main': dict(label='Strap', default='#0f0d0c', family='cloth')},
)


def build(ctx):
    t0, tw, td = ctx.t0, ctx.tw, ctx.td
    M = ctx.M_torso
    torso = ctx.part('torso')
    g = 2.4
    z0, z1 = t0 + 1.2, t0 + 3.0
    rrect_band(torso, 'strap', M, ctx.channel('main'), tw / 2 + g, td / 2 + g, 3.0 + g, z0, z1, lip=0, n=24)
    torso.box('buckle', (-1.2, td / 2 + g, z0 - 0.15), (1.2, td / 2 + g + 0.55, z1 + 0.15),
              ctx.channel('main', 'd1'), M=M)
