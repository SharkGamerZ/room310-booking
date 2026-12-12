"""Running shoes: a long, low shoe on a thick wedge sole that is deepest at the heel, with a bright side stripe.

The upper is low and sleek, the sole slopes from 3.2 cm at the heel to 1.4 cm at the toe, a stripe runs
along the outer side and a tab stands up at the heel. Channel `main` is the upper, `sole` the sole,
`accent` the stripe and heel tab.
"""

from lib.lowerkit import foot, foot_x, wedge
from lib.mesh import rbx

META = dict(
    id='runners', name='Running shoes', category='shoes', tags=['sneakers', 'running', 'sport'],
    author='room310', licence='CC0-1.0', layer=1,
    channels={'main': dict(label='Upper', default='#e8552f', family='cloth'),
              'sole': dict(label='Sole', default='#f0eee8', family='cloth'),
              'accent': dict(label='Stripe', default='#2b2d33', family='cloth')},
)


def build(ctx):
    main, sole, accent = ctx.channel('main'), ctx.channel('sole'), ctx.channel('accent')
    legs = ctx.part('legs')
    M = ctx.M_root
    f = foot(ctx)
    b, y0, y1, top = f['base'], f['y0'], f['y1'], f['top']
    for sx in (-1, 1):
        x0, x1 = foot_x(ctx, sx, inner=0.3, outer=0.5)
        wedge(legs, 'sole%d' % sx, M, sole, x0, x1, y0 - 0.4, y1 + 0.6, b, b + 3.4, b, b + 1.4)
        rbx(legs, 'upper%d' % sx, M, (x0 + 0.3, y0 + 0.2, b + 2.4), (x1 - 0.3, y1 - 0.2, top - 0.8), main, r=2.6, rt=3.0, seg=1)
        ox = x1 if sx > 0 else x0
        d = 0.25 if sx > 0 else -0.25
        legs.box('stripe%d' % sx, (min(ox - d * 0.4, ox + d), y0 + 4.0, b + 3.6), (max(ox - d * 0.4, ox + d), y1 - 5.5, top - 2.2), accent, M=M)
        legs.box('tab%d' % sx, (x0 + 2.4, y0 - 0.5, top - 3.4), (x1 - 2.4, y0 + 1.2, top + 0.8), accent, M=M)
