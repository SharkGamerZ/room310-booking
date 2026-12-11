"""Handlebar moustache

Sits on the upper lip between the nose and the painted mouth. Channel `main` is the colour;
the face painter draws the matching dark stripe under the nose.
"""

META = dict(
    id='handlebar', name='Handlebar moustache', category='moustache', tags=['moustache'],
    author='room310', licence='CC0-1.0', layer=1, options={'length': ['short', 'medium', 'long']},
    channels={'main': dict(label='Moustache', default='#3a2a23', family='hair')},
)

SPAN = {'short': 9.2, 'medium': 10.0, 'long': 10.8}
LIFT = {'short': 1.2, 'medium': 1.8, 'long': 2.4}


def build(ctx, length='medium'):
    hd, h0 = ctx.hd, ctx.h0
    M = ctx.M_head
    face = ctx.part('head')
    c = ctx.channel('main')
    edge = ctx.channel('main', 'd1')
    front = hd / 2
    y0, y1 = front - 0.2, front + 1.0
    span, lift = SPAN[length], LIFT[length]
    face.box('pad', (-4.2, y0, h0 + 16.6), (4.2, y1, h0 + 19.4), c, M=M, rv=0.9, seg=1)
    for sx in (-1, 1):
        xa, xb = sorted((sx * 3.6, sx * span))
        face.box('wing%d' % sx, (xa, y0, h0 + 16.2), (xb, y1 - 0.15, h0 + 18.6), c, M=M, rv=0.8, seg=1)
        ta, tb = sorted((sx * (span - 1.6), sx * (span + 0.9)))
        face.box('curl%d' % sx, (ta, y0 + 0.05, h0 + 18.0), (tb, y1 - 0.05, h0 + 19.3 + lift),
                 c, M=M, rv=0.6, seg=1)
        face.box('edge%d' % sx, (xa, y0 - 0.1, h0 + 15.9), (xb, y1 - 0.35, h0 + 16.35), edge, M=M)
