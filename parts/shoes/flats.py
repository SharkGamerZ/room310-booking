"""Ballet flats: a very low shoe with a rounded toe box, a thin sole and a bow, the top of the foot bare.

Channel `main` is the shoe, `sole` the sole, `accent` the bow, `skin` the foot and ankle (bound to the skin).
"""

from lib.lowerkit import foot, foot_x
from lib.mesh import rbx

META = dict(
    id='flats', name='Flats', category='shoes', tags=['flats', 'ballet', 'light'],
    author='room310', licence='CC0-1.0', layer=1,
    channels={'main': dict(label='Shoe', default='#cf4c6e', family='cloth'),
              'sole': dict(label='Sole', default='#2a2224', family='cloth'),
              'accent': dict(label='Bow', default='#f3dce2', family='cloth'),
              'skin': dict(label='Skin', default='#e8b592', family='skin')},
)


def build(ctx):
    main, sole, accent, skin = ctx.channel('main'), ctx.channel('sole'), ctx.channel('accent'), ctx.channel('skin')
    legs = ctx.part('legs')
    M = ctx.M_root
    f = foot(ctx)
    b, y0, y1, top = f['base'], f['y0'], f['y1'], f['top']
    length = y1 - y0
    for sx in (-1, 1):
        x0, x1 = foot_x(ctx, sx)
        a0, a1 = foot_x(ctx, sx, inner=-0.6, outer=-0.6)
        legs.box('sole%d' % sx, (x0, y0, b), (x1, y1, b + 1.2), sole, M=M)
        legs.box('foot%d' % sx, (a0, y0 + 0.8, b + 1.2), (a1, y0 + length * 0.58, b + 4.6), skin, M=M)
        legs.box('ankle%d' % sx, (a0 + 0.8, f['shaft_y'][0] + 0.2, b + 3.0), (a1 - 0.8, f['shaft_y'][1] - 0.2, top + 0.4), skin, M=M)
        rbx(legs, 'toebox%d' % sx, M, (x0, y0 + length * 0.44, b + 0.9), (x1, y1, b + 4.8), main, r=2.4, rt=2.4, seg=1)
        cx = (x0 + x1) / 2
        legs.box('bow%d' % sx, (cx - 1.5, y0 + length * 0.44 - 0.6, b + 4.6), (cx + 1.5, y0 + length * 0.44 + 2.4, b + 6.2), accent, M=M)
