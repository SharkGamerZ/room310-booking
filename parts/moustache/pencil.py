"""Pencil moustache: one thin, level line of hair along the lip

Sits on the upper lip between the nose and the painted mouth. Channel `main` is the colour; the face painter
draws the matching dark stripe under the nose. A narrow bar, no pad and no tips: the lightest of the set, a dark hairline in a clean face.
"""

META = dict(
    id='pencil', name='Pencil moustache', category='moustache', tags=['moustache'],
    author='room310', licence='CC0-1.0', layer=1, options={'length': ['short', 'medium', 'long']},
    channels={'main': dict(label='Moustache', default='#3a2a23', family='hair')},
)

SPAN = {'short': 7.6, 'medium': 9.0, 'long': 10.6}


def build(ctx, length='medium'):
    hd, h0 = ctx.hd, ctx.h0
    M = ctx.M_head
    face = ctx.part('head')
    c = ctx.channel('main')
    front = hd / 2
    y0, y1 = front - 0.1, front + 0.9
    span = SPAN[length]
    face.box('bar', (-span, y0, h0 + 17.4), (span, y1, h0 + 18.9), c, M=M, rv=0.4, seg=1)
