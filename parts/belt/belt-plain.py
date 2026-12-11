"""Plain belt: a band round the hips with a square buckle at the front.

Sits 2.4 cm outside the torso block, over a jacket too (belts and straps are outside the 2.2 cm
jacket band). Channel `main` is the strap, `buckle` the buckle.
"""

from lib.bands import rrect_band

META = dict(
    id='belt-plain', name='Plain belt', category='belt', tags=['belt'],
    author='room310', licence='CC0-1.0', layer=3,
    channels={'main': dict(label='Strap', default='#4a3426', family='cloth'),
              'buckle': dict(label='Buckle', default='#cdb86a', family='frame')},
)


def build(ctx):
    t0, tw, td = ctx.t0, ctx.tw, ctx.td
    M = ctx.M_torso
    torso = ctx.part('torso')
    g = 2.4
    z0, z1 = t0 + 1.0, t0 + 4.2
    rrect_band(torso, 'strap', M, ctx.channel('main'), tw / 2 + g, td / 2 + g, 3.0 + g, z0, z1, lip=0, n=24)
    torso.box('buckle', (-2.2, td / 2 + g, z0 - 0.3), (2.2, td / 2 + g + 0.9, z1 + 0.3), ctx.channel('buckle'),
              M=M, rv=0.4, seg=1)
