"""A small nose stud on the left nostril (the wearer's right, as seen from the front).

Channel `metal` is the stud colour.
"""

META = dict(
    id='nose-stud', name='Nose stud', category='piercing', tags=['piercing', 'nose', 'jewellery'],
    author='room310', licence='CC0-1.0', layer=2, slot=['nose'],
    channels={'metal': dict(label='Metal', default='#d9d9d2', family='frame')},
)


def build(ctx):
    hd, h0, hh = ctx.hd, ctx.h0, ctx.hh
    M = ctx.M_head
    ctx.part('head').box('stud', (1.4, hd / 2 + 0.3, h0 + hh * 0.355), (2.6, hd / 2 + 1.4, h0 + hh * 0.395),
                         ctx.channel('metal'), M=M, rv=0.3, seg=1)
