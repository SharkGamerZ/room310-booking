"""Classic moustache: a pad under the nose and two wings that droop slightly

Sits on the upper lip between the nose and the painted mouth. Channel `main` is the colour; the face painter
draws the matching dark stripe under the nose. Medium size, a soft arch: the everyday moustache.
"""

META = dict(
    id='moustache-classic', name='Classic moustache', category='moustache', tags=['moustache'],
    author='room310', licence='CC0-1.0', layer=1, options={'length': ['short', 'medium', 'long']},
    channels={'main': dict(label='Moustache', default='#3a2a23', family='hair')},
)

SPAN = {'short': 8.6, 'medium': 9.6, 'long': 10.6}


def build(ctx, length='medium'):
    hd, h0 = ctx.hd, ctx.h0
    M = ctx.M_head
    face = ctx.part('head')
    c = ctx.channel('main')
    front = hd / 2
    y0, y1 = front - 0.2, front + 1.3
    span = SPAN[length]
    face.box('pad', (-4.8, y0, h0 + 16.0), (4.8, y1, h0 + 19.4), c, M=M, rv=1.0, seg=1)
    for sx in (-1, 1):
        xa, xb = sorted((sx * 4.0, sx * span))
        face.box('wing%d' % sx, (xa, y0, h0 + 14.8), (xb, y1 - 0.15, h0 + 18.0), c, M=M, rv=0.9, seg=1)
