"""Chevron moustache

Sits on the upper lip between the nose and the painted mouth. Channel `main` is the colour;
the face painter draws the matching dark stripe under the nose.
"""

META = dict(
    id='chevron', name='Chevron moustache', category='moustache', tags=['moustache'],
    author='room310', licence='CC0-1.0', layer=1, options={'length': ['short', 'medium', 'long']},
    channels={'main': dict(label='Moustache', default='#3a2a23', family='hair')},
)

SPAN = {'short': 9.8, 'medium': 10.6, 'long': 11.4}


def build(ctx, length='medium'):
    hd, h0 = ctx.hd, ctx.h0
    M = ctx.M_head
    face = ctx.part('head')
    c = ctx.channel('main')
    edge = ctx.channel('main', 'd1')
    front = hd / 2
    y0, y1 = front - 0.2, front + 1.0
    span = SPAN[length]
    face.box('pad', (-4.6, y0, h0 + 16.8), (4.6, y1, h0 + 19.0), c, M=M, rv=0.9, seg=1)
    for sx in (-1, 1):
        xa, xb = sorted((sx * 3.9, sx * span))
        face.box('wing%d' % sx, (xa, y0, h0 + 17.3), (xb, y1 - 0.12, h0 + 20.0), c, M=M, rv=0.8, seg=1)
        face.box('edge%d' % sx, (xa, y0 - 0.1, h0 + 17.0), (xb, y1 - 0.35, h0 + 17.45), edge, M=M)
