"""A small bar through the left eyebrow (the wearer's right), with a ball at each end.

Channel `metal` is the bar colour.
"""

META = dict(
    id='brow-bar', name='Eyebrow bar', category='piercing', tags=['piercing', 'brow', 'jewellery'],
    author='room310', licence='CC0-1.0', layer=2, slot=['brow-piercing'],
    channels={'metal': dict(label='Metal', default='#d9d9d2', family='frame')},
)


def build(ctx):
    hd, h0, hh = ctx.hd, ctx.h0, ctx.hh
    M = ctx.M_head
    ctx.part('head').box('bar', (4.8, hd / 2 + 0.3, h0 + hh * 0.585), (7.0, hd / 2 + 1.3, h0 + hh * 0.625),
                         ctx.channel('metal'), M=M, rv=0.3, seg=1)
