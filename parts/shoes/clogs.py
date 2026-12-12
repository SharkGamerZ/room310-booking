"""Clogs: a thick wooden sole, a high rounded toe box in leather and a bare heel.

The sole is 4.6 cm deep, deeper than any other shoe, so the foot stands visibly higher. Channel `main` is the
leather toe box, `sole` the wood, `skin` the foot and ankle (bound to the character's skin).
"""

from lib.lowerkit import foot, foot_x
from lib.mesh import rbx

META = dict(
    id='clogs', name='Clogs', category='shoes', tags=['clogs', 'wood', 'casual'],
    author='room310', licence='CC0-1.0', layer=1,
    channels={'main': dict(label='Leather', default='#4d6b8c', family='cloth'),
              'sole': dict(label='Wood', default='#d6aa6a', family='cloth'),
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
        x0, x1 = foot_x(ctx, sx, inner=0.4, outer=1.0)
        a0, a1 = foot_x(ctx, sx, inner=-0.4, outer=-0.4)
        legs.box('sole%d' % sx, (x0, y0 - 0.2, b), (x1, y1 + 0.8, b + 4.6), sole, M=M)
        legs.box('foot%d' % sx, (a0, y0 + 0.8, b + 4.6), (a1, y0 + length * 0.5, b + 7.0), skin, M=M)
        legs.box('ankle%d' % sx, (a0 + 0.8, f['shaft_y'][0] + 0.2, b + 5.6), (a1 - 0.8, f['shaft_y'][1] - 0.2, top + 0.4), skin, M=M)
        rbx(legs, 'toebox%d' % sx, M, (x0 + 0.1, y0 + length * 0.36, b + 4.2), (x1 - 0.1, y1 + 0.6, b + 9.0), main, r=3.0, rt=3.4, seg=1)
