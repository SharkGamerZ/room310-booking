"""Chevron moustache: a thick, square block of hair that fills the whole upper lip

Sits on the upper lip between the nose and the painted mouth. Channel `main` is the colour; the face painter
draws the matching dark stripe under the nose. Tall and straight-edged (no droop, no tips), the heaviest short moustache.
"""

META = dict(
    id='chevron', name='Chevron moustache', category='moustache', tags=['moustache'],
    author='room310', licence='CC0-1.0', layer=1, options={'length': ['short', 'medium', 'long']},
    channels={'main': dict(label='Moustache', default='#3a2a23', family='hair')},
)

SPAN = {'short': 8.2, 'medium': 9.2, 'long': 10.2}


def build(ctx, length='medium'):
    hd, h0 = ctx.hd, ctx.h0
    M = ctx.M_head
    face = ctx.part('head')
    c = ctx.channel('main')
    edge = ctx.channel('main', 'd1')
    front = hd / 2
    y0, y1 = front - 0.2, front + 1.4
    span = SPAN[length]
    face.box('block', (-span, y0, h0 + 15.2), (span, y1, h0 + 20.4), c, M=M, rv=1.0, seg=1)
    face.box('edge', (-span + 0.4, y0 - 0.1, h0 + 14.9), (span - 0.4, y1 - 0.4, h0 + 15.5), edge, M=M)
