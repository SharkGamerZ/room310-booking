"""A pair of ear studs, one in each ear lobe.

Placed in `ear-l`, it also takes `ear-r`, so the look file cannot wear a different earring on the
other side by mistake. Channel `metal` is the colour of the stud.
"""

META = dict(
    id='stud-pair', name='Ear studs', category='earring', tags=['earring', 'stud', 'jewellery'],
    author='room310', licence='CC0-1.0', layer=2, slot=['ear-l'], occupies=['ear-r'],
    channels={'metal': dict(label='Metal', default='#e6c65a', family='frame')},
)


def build(ctx):
    hw, hd, h0, hh = ctx.hw, ctx.hd, ctx.h0, ctx.hh
    M = ctx.M_head
    head = ctx.part('head')
    for sx in (-1, 1):
        x0, x1 = sorted((sx * (hw / 2 + 2.2), sx * (hw / 2 + 4.0)))
        head.box('stud%d' % sx, (x0, hd * 0.12, h0 + hh * 0.30), (x1, hd * 0.20, h0 + hh * 0.37),
                 ctx.channel('metal'), M=M, rv=0.3, seg=1)
