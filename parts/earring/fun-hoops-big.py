"""Big gold hoops: a wide ring hanging from each ear, 13 cm across.

Placed in `ear-l` it also takes `ear-r` (a pair). Each hoop is a thin ring standing in the side plane of the head,
hanging from the ear lobe so its lower half shows beside the jaw. Channel `metal` is the metal.
"""

from lib.funkit import ring

META = dict(
    id='fun-hoops-big', name='Big hoops', category='earring', tags=['earring', 'hoop', 'jewellery', 'fun'],
    author='room310', licence='CC0-1.0', layer=2, slot=['ear-l'], occupies=['ear-r'],
    channels={'metal': dict(label='Metal', default='#e8b930', family='frame')},
)


def build(ctx):
    hw, hd, h0, hh = ctx.hw, ctx.hd, ctx.h0, ctx.hh
    M = ctx.M_head
    head = ctx.part('head')
    for sx in (-1, 1):
        ring(head, 'hoop%d' % sx, M, ctx.channel('metal'), (sx * (hw / 2 + 2.0), hd * 0.16, h0 + hh * 0.44 - 6.4), 'x',
             6.6, 1.1, n=10, sides=3)
