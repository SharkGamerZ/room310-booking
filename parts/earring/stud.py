"""Small gold ear studs, one box in each ear lobe (or one, by option).

Wrapped from the `earring` boxes of `person()` (Chiara wears two, Andrea one on the left). Placed in
`ear-l` it also takes `ear-r`, so the look file cannot wear a different earring on the other side. Option
`side`: `both` (default), `left` or `right` (left is the person's left, the `arm-l` side). Channel `metal`
is the colour of the stud.
"""

META = dict(
    id='stud', name='Gold stud', category='earring', tags=['earring', 'stud', 'jewellery'],
    author='room310', licence='CC0-1.0', legacy=True, layer=2, slot=['ear-l'], occupies=['ear-r'],
    options={'side': ['both', 'left', 'right']},
    channels={'metal': dict(label='Metal', default='#e9bb3a', family='cloth')},
)


def build(ctx, side='both'):
    hw, h0, hh = ctx.hw, ctx.h0, ctx.hh
    head = ctx.part('head')
    z = h0 + hh * 0.40
    for sx in (-1, 1):
        if (side == 'left' and sx > 0) or (side == 'right' and sx < 0):
            continue
        x = sx * (hw / 2 + 0.5)
        head.box('stud%d' % sx, (x - 0.6, 0.5 - 0.6, z - 1.2), (x + 0.6, 0.5 + 0.6, z + 0.8),
                 ctx.channel('metal'), M=ctx.M_head)
