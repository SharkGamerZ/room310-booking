"""Classic moustache: a centre pad under the nose and two drooping wings, one hair colour.

Sits on the upper lip between the nose and the painted mouth. Channel `main` is the colour. The
face painter draws the matching dark stripe on the face when a moustache is worn.
"""

META = dict(
    id='moustache-classic', name='Classic moustache', category='moustache', tags=['moustache'],
    author='room310', licence='CC0-1.0', layer=1,
    channels={'main': dict(label='Moustache', default='#3a2a23', family='hair')},
)


def build(ctx):
    hw, hd, h0, hh, shh = ctx.hw, ctx.hd, ctx.h0, ctx.hh, ctx.shh
    M = ctx.M_head
    c = ctx.channel('main')
    head = ctx.part('head')
    y0, y1 = hd / 2 - 0.2, hd / 2 + 1.5
    z0, z1 = h0 + hh * 0.315, h0 + hh * 0.385
    head.box('pad', (-hw * 0.10, y0, z0), (hw * 0.10, y1, z1), c, M=M, rv=0.8, seg=1)
    for sx in (-1, 1):
        xa, xb = sorted((sx * hw * 0.08, sx * hw * 0.24))
        head.box('wing%d' % sx, (xa, y0, z0 - 1.4), (xb, y1 - 0.2, z1 - 1.0), c, M=M, rv=0.7, seg=1)
