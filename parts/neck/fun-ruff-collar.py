"""Ruff collar: a wide frilly disc round the neck, resting on the shoulders like a painting from 1600.

Two flat ring sheets, the lower 11 cm and the upper 8 cm wider than the torso on each side, both drooping at the edge. It lies on the shoulders (outside a jacket's 2.2 cm band) and the head sits in the middle, so it
frames the face from every direction. Channel `main` is the cloth, `edge` the lower frill (pink by default so it stands out on a plain tee).
"""

from lib.funkit import sheet_ring

META = dict(
    id='fun-ruff-collar', name='Ruff collar', category='neck', tags=['ruff', 'collar', 'historical', 'fun'],
    author='room310', licence='CC0-1.0', layer=3, slot=['neck-a'], hides=['beard-chin'],
    channels={'main': dict(label='Cloth', default='#f3efe6', family='cloth'),
              'edge': dict(label='Lower frill', default='#e8608f', family='cloth')},
)


def build(ctx):
    t1, tw, td = ctx.t1, ctx.tw, ctx.td
    M = ctx.M_torso
    torso = ctx.part('torso')
    a0, b0 = tw / 2 + 3.4, td / 2 + 3.4
    # two flat sheets (a lower, wider frill and a smaller one above it), each double sided
    sheet_ring(torso, 'frill', M, ctx.channel('edge'), (a0, b0, 6.0), (tw / 2 + 12.0, td / 2 + 11.5, 10.0), t1 - 0.8, t1 - 5.6, n=14)
    sheet_ring(torso, 'top', M, ctx.channel('main'), (a0 - 1.6, b0 - 1.6, 5.0), (tw / 2 + 9.2, td / 2 + 8.8, 8.0), t1 + 1.8, t1 - 1.4, n=14)
