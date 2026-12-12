"""Slides: a thick foam sole and one wide strap over the foot, toes and heel bare.

Channel `main` is the strap, `sole` the sole, `skin` the foot and ankle (bound to the character's skin).
"""

from lib.lowerkit import foot, foot_x
from lib.mesh import rbx

META = dict(
    id='slides', name='Slides', category='shoes', tags=['slides', 'open', 'sport', 'summer'],
    author='room310', licence='CC0-1.0', layer=1,
    channels={'main': dict(label='Strap', default='#232831', family='cloth'),
              'sole': dict(label='Sole', default='#f1efe8', family='cloth'),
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
        x0, x1 = foot_x(ctx, sx, inner=0.5, outer=1.0)
        a0, a1 = foot_x(ctx, sx, inner=-0.4, outer=-0.4)
        legs.box('sole%d' % sx, (x0, y0 - 0.3, b), (x1, y1 + 0.6, b + 3.0), sole, M=M)
        legs.box('foot%d' % sx, (a0, y0 + 0.6, b + 3.0), (a1, y1 - 0.4, b + 5.6), skin, M=M)
        legs.box('ankle%d' % sx, (a0 + 0.8, f['shaft_y'][0] + 0.2, b + 4.0), (a1 - 0.8, f['shaft_y'][1] - 0.2, top + 0.4), skin, M=M)
        rbx(legs, 'strap%d' % sx, M, (x0 + 0.1, y0 + length * 0.42, b + 3.0), (x1 - 0.1, y0 + length * 0.42 + 6.6, b + 7.2), main, r=1.6, rt=2.4, seg=1)
