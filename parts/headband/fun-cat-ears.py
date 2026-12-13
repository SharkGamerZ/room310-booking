"""Cat-ear headband: a thin band over the top of the head with two tall pyramid ears with pink tips.

The band follows the skull over the crown as a 4.6 cm deep strip from 1 cm to 5.6 cm off it (round 1212, W21: it touches a bald or buzzed head and still shows over the hair), the ears are 15 cm tall pyramids. Does not hide hair. Channel `main` is the band and the ears, `inner` the tips of the ears.
"""

from lib.funkit import head_arc, wire
from lib.hairfit import BAND

META = dict(
    id='fun-cat-ears', name='Cat ears', category='headband', tags=['ears', 'cat', 'headband', 'fun'],
    author='room310', licence='CC0-1.0', layer=2, conflicts=BAND,
    channels={'main': dict(label='Band and ears', default='#f1ebe0', family='cloth'),
              'inner': dict(label='Ear tips', default='#f27aa8', family='cloth')},
)


def build(ctx):
    h1 = ctx.h1
    M = ctx.M_head
    head = ctx.part('head')
    main, inner = ctx.channel('main'), ctx.channel('inner')
    wire(head, 'band', M, main, head_arc(ctx, 3.3, h1 - 15.0, n=2), 0.9, 2.3)
    for sx in (-1, 1):
        cx = sx * 11.5
        # an upright four-sided pyramid reads as an ear from every room direction; the tip is dipped in the second colour
        head.cyl('ear%d' % sx, (cx, 0.0, h1 + 0.6), 8.6, 8.8, main, M=M, seg=4, r2=4.2)
        head.cyl('tip%d' % sx, (cx, 0.0, h1 + 9.2), 4.2, 6.2, inner, M=M, seg=4, r2=0.6)
