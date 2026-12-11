"""Walrus moustache: a heavy bush that droops past the mouth corners

Sits on the upper lip between the nose and the painted mouth. Channel `main` is the colour; the face painter
draws the matching dark stripe under the nose. Wide and tall, its wings hang 5 to 7 cm down each side of the mouth: the biggest of the set.
"""

META = dict(
    id='walrus', name='Walrus moustache', category='moustache', tags=['moustache'],
    author='room310', licence='CC0-1.0', layer=1, options={'length': ['short', 'medium', 'long']},
    channels={'main': dict(label='Moustache', default='#3a2a23', family='hair')},
)

SPAN = {'short': 10.6, 'medium': 11.6, 'long': 12.6}
DROOP = {'short': 11.4, 'medium': 10.2, 'long': 9.0}


def build(ctx, length='medium'):
    hd, h0 = ctx.hd, ctx.h0
    M = ctx.M_head
    face = ctx.part('head')
    c = ctx.channel('main')
    edge = ctx.channel('main', 'd1')
    front = hd / 2
    y0, y1 = front - 0.2, front + 1.5
    span, droop = SPAN[length], DROOP[length]
    face.box('pad', (-5.6, y0, h0 + 15.0), (5.6, y1, h0 + 19.6), c, M=M, rv=1.2, seg=1)
    for sx in (-1, 1):
        xa, xb = sorted((sx * 4.6, sx * span))
        face.box('wing%d' % sx, (xa, y0, h0 + droop), (xb, y1 - 0.1, h0 + 19.0), c, M=M, rv=1.4, seg=1)
        face.box('edge%d' % sx, (xa, y0 - 0.1, h0 + droop - 0.3), (xb, y1 - 0.35, h0 + droop + 0.2), edge, M=M)
