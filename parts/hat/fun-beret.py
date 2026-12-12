"""Beret: a soft flat pancake worn tilted to one side, with a little stalk, over a snug band.

The pancake is a squashed lump 29 cm across, pushed 5 cm to the right so one side overhangs the ear. A band 2.2 cm
off the skull keeps it on the head. Hides the hair crown. Channel `main` is the felt, `stalk` the stalk.
"""

from mathutils import Matrix

from lib.funkit import head_box

META = dict(
    id='fun-beret', name='Beret', category='hat', tags=['beret', 'artist', 'fun'],
    author='room310', licence='CC0-1.0', layer=2, hides=['hair-crown'],
    channels={'main': dict(label='Felt', default='#8f2f3d', family='cloth'),
              'stalk': dict(label='Stalk', default='#4a1a22', family='cloth')},
)


def build(ctx):
    h1 = ctx.h1
    M = ctx.M_head
    head = ctx.part('head')
    main = ctx.channel('main')
    head_box(ctx, head, 'band', M, main, 2.3, h1 - 8.6, h1 + 1.0)
    # the pancake and its stalk tilt together about the middle of the crown, low side to the right
    c = (5.0, 0.5, h1 + 1.8)
    Mt = M @ Matrix.Translation(c) @ Matrix.Rotation(-0.30, 4, 'Y') @ Matrix.Translation((-c[0], -c[1], -c[2]))
    head.lump('pancake', c, 1.0, main, M=Mt, scale=(17.5, 15.6, 6.2))
    head.box('stalk', (3.5, -1.5, h1 + 7.4), (6.5, 1.5, h1 + 10.6), ctx.channel('stalk'), M=Mt)
