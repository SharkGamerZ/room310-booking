"""Beret: a soft flat pancake worn tilted to one side, with a little stalk, over a snug band.

The pancake is a squashed lump 29 cm across and 19 cm thick, pushed 5 cm to the right so one side overhangs the ear. A band
4.4 cm off the skull keeps it on the head. Round 1212 (W20, W20c): the beret no longer hides the hair; the pancake is thick enough
to cover a short or medium hair dome, and tall or bulky hair is listed in `conflicts`. Channel `main` is the felt, `stalk`
the stalk.
"""

from mathutils import Matrix

from lib.funkit import head_box
from lib.hairfit import BERET

META = dict(
    id='fun-beret', name='Beret', category='hat', tags=['beret', 'artist', 'fun'],
    author='room310', licence='CC0-1.0', layer=2, conflicts=BERET,
    channels={'main': dict(label='Felt', default='#8f2f3d', family='cloth'),
              'stalk': dict(label='Stalk', default='#4a1a22', family='cloth')},
)


def build(ctx):
    h1 = ctx.h1
    M = ctx.M_head
    head = ctx.part('head')
    main = ctx.channel('main')
    head_box(ctx, head, 'band', M, main, 4.4, h1 - 8.6, h1 + 6.4, extra=-3.5)
    # the pancake and its stalk tilt together about the middle of the crown, low side to the right
    c = (4.0, 0.5, h1 + 6.2)
    Mt = M @ Matrix.Translation(c) @ Matrix.Rotation(-0.22, 4, 'Y') @ Matrix.Translation((-c[0], -c[1], -c[2]))
    head.lump('pancake', c, 1.0, main, M=Mt, scale=(17.5, 15.6, 9.5))
    head.box('stalk', (3.5, -1.5, h1 + 11.4), (6.5, 1.5, h1 + 14.6), ctx.channel('stalk'), M=Mt)
