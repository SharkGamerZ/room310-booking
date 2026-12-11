"""Handlebar moustache: a bar over the lip whose tips are waxed up into curls

Sits on the upper lip between the nose and the painted mouth. Channel `main` is the colour; the face painter
draws the matching dark stripe under the nose. The curled tips rise 3 to 6 cm above the bar, so the outline has two small horns.
"""

META = dict(
    id='handlebar', name='Handlebar moustache', category='moustache', tags=['moustache'],
    author='room310', licence='CC0-1.0', layer=1, options={'length': ['short', 'medium', 'long']},
    channels={'main': dict(label='Moustache', default='#3a2a23', family='hair')},
)

SPAN = {'short': 9.8, 'medium': 10.6, 'long': 11.4}
LIFT = {'short': 3.2, 'medium': 4.6, 'long': 6.0}


def build(ctx, length='medium'):
    hd, h0 = ctx.hd, ctx.h0
    M = ctx.M_head
    face = ctx.part('head')
    c = ctx.channel('main')
    edge = ctx.channel('main', 'd1')
    front = hd / 2
    y0, y1 = front - 0.2, front + 1.2
    span, lift = SPAN[length], LIFT[length]
    face.box('pad', (-4.4, y0, h0 + 16.4), (4.4, y1, h0 + 19.6), c, M=M, rv=1.0, seg=1)
    for sx in (-1, 1):
        xa, xb = sorted((sx * 3.8, sx * span))
        face.box('wing%d' % sx, (xa, y0, h0 + 16.2), (xb, y1 - 0.15, h0 + 18.6), c, M=M, rv=0.8, seg=1)
        ta, tb = sorted((sx * (span - 1.8), sx * (span + 1.2)))
        face.box('curl%d' % sx, (ta, y0 + 0.05, h0 + 17.6), (tb, y1 - 0.05, h0 + 19.0 + lift), c, M=M, rv=0.9, seg=1)
        face.box('edge%d' % sx, (xa, y0 - 0.1, h0 + 15.9), (xb, y1 - 0.4, h0 + 16.35), edge, M=M)
