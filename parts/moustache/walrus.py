"""Walrus moustache

Sits on the upper lip between the nose and the painted mouth. Channel `main` is the colour;
the face painter draws the matching dark stripe under the nose.
"""

META = dict(
    id='walrus', name='Walrus moustache', category='moustache', tags=['moustache'],
    author='room310', licence='CC0-1.0', layer=1, options={'length': ['short', 'medium', 'long']},
    channels={'main': dict(label='Moustache', default='#3a2a23', family='hair')},
)

SPAN = {'short': 10.2, 'medium': 10.8, 'long': 11.4}
DROOP = {'short': 15.0, 'medium': 14.2, 'long': 13.4}


def build(ctx, length='medium'):
    hd, h0 = ctx.hd, ctx.h0
    M = ctx.M_head
    face = ctx.part('head')
    c = ctx.channel('main')
    edge = ctx.channel('main', 'd1')
    front = hd / 2
    y0, y1 = front - 0.2, front + 1.1
    span, droop = SPAN[length], DROOP[length]
    face.box('pad', (-5.2, y0, h0 + 16.0), (5.2, y1, h0 + 19.2), c, M=M, rv=0.9, seg=1)
    for sx in (-1, 1):
        xa, xb = sorted((sx * 4.4, sx * span))
        face.box('wing%d' % sx, (xa, y0, h0 + droop), (xb, y1 - 0.1, h0 + 18.4), c, M=M, rv=0.8, seg=1)
        face.box('edge%d' % sx, (xa, y0 - 0.1, h0 + droop - 0.3), (xb, y1 - 0.35, h0 + droop + 0.15),
                 edge, M=M)
