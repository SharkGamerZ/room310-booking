"""Pencil moustache

Sits on the upper lip between the nose and the painted mouth. Channel `main` is the colour;
the face painter draws the matching dark stripe under the nose.
"""

META = dict(
    id='pencil', name='Pencil moustache', category='moustache', tags=['moustache'],
    author='room310', licence='CC0-1.0', layer=1, options={'length': ['short', 'medium', 'long']},
    channels={'main': dict(label='Moustache', default='#3a2a23', family='hair')},
)

SPAN = {'short': 8.4, 'medium': 9.2, 'long': 10.0}


def build(ctx, length='medium'):
    hd, h0 = ctx.hd, ctx.h0
    M = ctx.M_head
    face = ctx.part('head')
    c = ctx.channel('main')
    edge = ctx.channel('main', 'd1')
    front = hd / 2
    span = SPAN[length]
    y0, y1 = front - 0.1, front + 0.8
    face.box('bar', (-span, y0, h0 + 18.3), (span, y1, h0 + 19.3), c, M=M, rv=0.3, seg=1)
    for sx in (-1, 1):
        xa, xb = sorted((sx * (span - 2.6), sx * span))
        face.box('end%d' % sx, (xa, y0, h0 + 18.0), (xb, y1 - 0.1, h0 + 19.0), c, M=M, rv=0.3, seg=1)
        face.box('edge%d' % sx, (xa, y0 - 0.1, h0 + 17.75), (xb, y1 - 0.25, h0 + 18.1), edge, M=M)
