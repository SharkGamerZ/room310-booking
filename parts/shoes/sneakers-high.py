"""High-top sneakers: a low sneaker with a padded ankle shaft, a contrast toe cap.

The shaft rises to 19 cm, 9 cm over the shoe, so it shows under shorts, skirts and cropped trousers (inside
long ones it is hidden). Channel `main` is the upper and shaft, `sole` the sole, `accent` the toe cap.
"""

from lib.lowerkit import foot, foot_x
from lib.mesh import rbx

META = dict(
    id='sneakers-high', name='High-top sneakers', category='shoes', tags=['sneakers', 'high-top', 'casual'],
    author='room310', licence='CC0-1.0', layer=1,
    channels={'main': dict(label='Upper', default='#2c3a52', family='cloth'),
              'sole': dict(label='Sole', default='#ecebe4', family='cloth'),
              'accent': dict(label='Toe cap', default='#e8e6df', family='cloth')},
)


def build(ctx):
    main, sole, accent = ctx.channel('main'), ctx.channel('sole'), ctx.channel('accent')
    legs = ctx.part('legs')
    M = ctx.M_root
    f = foot(ctx)
    b, y0, y1 = f['base'], f['y0'], f['y1']
    for sx in (-1, 1):
        x0, x1 = foot_x(ctx, sx)
        sa, sb = foot_x(ctx, sx, inner=-0.45, outer=-0.45)
        legs.box('sole%d' % sx, (x0, y0, b), (x1, y1, b + 2.4), sole, M=M)
        rbx(legs, 'upper%d' % sx, M, (x0, y0, b + 2.0), (x1, y1, f['top']), main, r=2.4, rt=2.0, seg=1)
        legs.box('cap%d' % sx, (x0 - 0.15, y1 - 4.8, b + 2.4), (x1 + 0.15, y1 + 0.15, b + 5.4), accent, M=M)
        rbx(legs, 'shaft%d' % sx, M, (sa, f['shaft_y'][0], f['top'] - 1.0), (sb, f['shaft_y'][1], 19.4), main, r=1.8, rt=0, seg=1)
