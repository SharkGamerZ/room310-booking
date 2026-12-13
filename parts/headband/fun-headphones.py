"""Big over-ear headphones: a band over the top of the head and two fat ear cups in a second colour.

The band is a 4.8 cm deep strip from 1 cm to 5.8 cm off the skull (round 1212, W21: it touches a bald or buzzed head and still shows over the hair); each cup is 6 cm thick, 17 cm tall and 16 cm deep over the ear, with a pad on the
inside. Does not hide hair (long hair falls past the cups). Channel `main` is the band and the cups, `pad` the
cushions and the cup caps.
"""

from lib.funkit import head_arc, wire
from lib.hairfit import BAND

META = dict(
    id='fun-headphones', name='Headphones', category='headband', tags=['headphones', 'music', 'fun'],
    author='room310', licence='CC0-1.0', layer=2, conflicts=BAND,
    channels={'main': dict(label='Band', default='#2c2c33', family='cloth'),
              'pad': dict(label='Cups', default='#f0521f', family='cloth')},
)


def build(ctx):
    h0, hh, hw = ctx.h0, ctx.hh, ctx.hw
    M = ctx.M_head
    head = ctx.part('head')
    main, pad = ctx.channel('main'), ctx.channel('pad')
    ear_z = h0 + 0.44 * hh
    wire(head, 'band', M, main, head_arc(ctx, 3.4, ear_z + 6.0, n=2), 1.0, 2.4)
    for sx in (-1, 1):
        x0, x1 = sorted((sx * (hw / 2 + 0.2), sx * (hw / 2 + 6.0)))
        head.box('cup%d' % sx, (x0, -2.4, ear_z - 8.2), (x1, 13.6, ear_z + 8.2), pad, M=M, rv=2.6, seg=1)
        xa, xb = sorted((sx * (hw / 2 + 5.8), sx * (hw / 2 + 6.4)))
        head.box('cap%d' % sx, (xa, 0.8, ear_z - 4.6), (xb, 10.4, ear_z + 4.6), main, M=M, rv=1.2, seg=1)
