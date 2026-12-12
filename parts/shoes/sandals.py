"""Sandals: a flat sole, three leather straps and bare skin showing between them.

The foot is skin (bound to the character's skin). Straps cross the toes, the instep and the heel. Channel
`main` is the straps, `sole` the sole, `skin` the foot and ankle.
"""

from lib.lowerkit import foot, foot_x

META = dict(
    id='sandals', name='Sandals', category='shoes', tags=['sandals', 'open', 'summer'],
    author='room310', licence='CC0-1.0', layer=1,
    channels={'main': dict(label='Straps', default='#8a4f2c', family='cloth'),
              'sole': dict(label='Sole', default='#d9c8a0', family='cloth'),
              'skin': dict(label='Skin', default='#e8b592', family='skin')},
)


def build(ctx):
    main, sole, skin = ctx.channel('main'), ctx.channel('sole'), ctx.channel('skin')
    legs = ctx.part('legs')
    M = ctx.M_root
    f = foot(ctx)
    b, y0, y1, top = f['base'], f['y0'], f['y1'], f['top']
    length = y1 - y0
    for sx in (-1, 1):
        x0, x1 = foot_x(ctx, sx)
        a0, a1 = foot_x(ctx, sx, inner=-0.4, outer=-0.4)
        legs.box('sole%d' % sx, (x0, y0, b), (x1, y1, b + 1.8), sole, M=M)
        legs.box('foot%d' % sx, (a0, y0 + 1.0, b + 1.8), (a1, y1 - 0.8, b + 4.6), skin, M=M)
        legs.box('ankle%d' % sx, (a0 + 0.8, f['shaft_y'][0] + 0.2, b + 3.0), (a1 - 0.8, f['shaft_y'][1] - 0.2, top + 0.4), skin, M=M)
        legs.box('toes%d' % sx, (x0 + 0.1, y0 + length * 0.66, b + 3.8), (x1 - 0.1, y0 + length * 0.66 + 2.6, b + 5.6), main, M=M)
        legs.box('instep%d' % sx, (x0 + 0.1, y0 + length * 0.36, b + 4.0), (x1 - 0.1, y0 + length * 0.36 + 2.6, b + 6.0), main, M=M)
        legs.box('heel%d' % sx, (a0 + 0.2, y0 - 0.1, b + 1.8), (a1 - 0.2, y0 + 1.8, b + 6.4), main, M=M)
