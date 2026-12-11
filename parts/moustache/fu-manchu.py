"""Fu Manchu: a slim moustache whose two long tips hang straight down past the chin line

Sits on the upper lip between the nose and the painted mouth. Channel `main` is the colour; the face painter
draws the matching dark stripe under the nose. The tips are thin strips that hang from the mouth corners down to 3 to 7 cm above the chin plane, the longest vertical outline of any moustache.
"""

META = dict(
    id='fu-manchu', name='Fu Manchu', category='moustache', tags=['moustache', 'long'],
    author='room310', licence='CC0-1.0', layer=1, options={'length': ['short', 'medium', 'long']},
    channels={'main': dict(label='Moustache', default='#3a2a23', family='hair')},
)

HANG = {'short': 9.0, 'medium': 5.0, 'long': 1.5}   # height of the tips' lower end above the chin plane (cm)


def build(ctx, length='medium'):
    hd, h0 = ctx.hd, ctx.h0
    M = ctx.M_head
    face = ctx.part('head')
    c = ctx.channel('main')
    edge = ctx.channel('main', 'd1')
    front = hd / 2
    y0, y1 = front - 0.2, front + 1.1
    face.box('pad', (-4.4, y0, h0 + 16.6), (4.4, y1, h0 + 19.2), c, M=M, rv=0.9, seg=1)
    for sx in (-1, 1):
        xa, xb = sorted((sx * 3.6, sx * 8.4))
        face.box('wing%d' % sx, (xa, y0, h0 + 15.4), (xb, y1 - 0.1, h0 + 18.4), c, M=M, rv=0.8, seg=1)
        ta, tb = sorted((sx * 6.8, sx * 8.9))
        face.box('tip%d' % sx, (ta, y0 + 0.05, h0 + HANG[length]), (tb, y1 - 0.2, h0 + 16.0), c, M=M, rv=0.7, seg=1)
        face.box('edge%d' % sx, (xa, y0 - 0.1, h0 + 15.1), (xb, y1 - 0.4, h0 + 15.55), edge, M=M)
