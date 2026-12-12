"""Chelsea boots: a leather ankle boot with a plain shaft to 17 cm and a dark elastic panel at the side.

Seated and standing. The shaft shows under shorts, skirts and cropped trousers. Channel `main` is the leather,
`sole` the sole, `accent` the elastic side panel.
"""

from lib.lowerkit import foot, foot_x
from lib.mesh import rbx

META = dict(
    id='boots-chelsea', name='Chelsea boots', category='shoes', tags=['boots', 'leather', 'ankle'],
    author='room310', licence='CC0-1.0', layer=1,
    channels={'main': dict(label='Leather', default='#7a4a2c', family='cloth'),
              'sole': dict(label='Sole', default='#1f1814', family='cloth'),
              'accent': dict(label='Elastic', default='#26272b', family='cloth')},
)


def build(ctx):
    main, sole, accent = ctx.channel('main'), ctx.channel('sole'), ctx.channel('accent')
    legs = ctx.part('legs')
    M = ctx.M_root
    f = foot(ctx)
    b, y0, y1, top = f['base'], f['y0'], f['y1'], f['top']
    for sx in (-1, 1):
        x0, x1 = foot_x(ctx, sx)
        sa, sb = foot_x(ctx, sx, inner=-0.45, outer=-0.45)
        legs.box('sole%d' % sx, (x0, y0, b), (x1, y1, b + 1.8), sole, M=M)
        rbx(legs, 'upper%d' % sx, M, (x0, y0, b + 1.4), (x1, y1, top), main, r=2.4, rt=2.4, seg=1)
        rbx(legs, 'shaft%d' % sx, M, (sa, f['shaft_y'][0], top - 1.0), (sb, f['shaft_y'][1], 17.4), main, r=1.8, rt=0, seg=1)
        ox = sb if sx > 0 else sa
        d = 0.3 if sx > 0 else -0.3
        legs.box('elastic%d' % sx, (min(ox, ox + d), f['shaft_y'][0] + 1.6, top + 1.0), (max(ox, ox + d), f['shaft_y'][1] - 1.6, top + 7.0), accent, M=M)
