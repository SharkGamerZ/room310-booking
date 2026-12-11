"""A round enamel pin on the left chest: a coloured disc on a metal rim.

Sits 2.3 cm in front of the torso block, outside the 2.2 cm jacket band, so it shows over a shirt
and over a jacket. Channel `face` is the enamel, `rim` the metal edge.
"""

META = dict(
    id='badge-round', name='Round pin', category='pin', tags=['pin', 'badge', 'jewellery'],
    author='room310', licence='CC0-1.0', layer=3,
    channels={'face': dict(label='Enamel', default='#d94f3d', family='cloth'),
              'rim': dict(label='Rim', default='#d9d9d2', family='frame')},
)


def build(ctx):
    t1, td = ctx.t1, ctx.td
    M = ctx.M_torso
    torso = ctx.part('torso')
    y = td / 2 + 2.3
    cx, cz = 7.0, t1 - 9.0
    torso.box('rim', (cx - 2.1, y, cz - 2.1), (cx + 2.1, y + 0.5, cz + 2.1), ctx.channel('rim'), M=M, rv=0.9, seg=1)
    torso.box('face', (cx - 1.5, y + 0.4, cz - 1.5), (cx + 1.5, y + 0.9, cz + 1.5), ctx.channel('face'), M=M,
              rv=0.6, seg=1)
