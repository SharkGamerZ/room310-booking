"""Loafers: a low burgundy slip-on with a gold penny strap and a thin sole with a small heel.

A step more casual than `shoes-dress` (black, no strap). Channel `main` is the leather, `sole` the sole and heel,
`accent` the strap.
"""

from lib.lowerkit import foot, foot_x
from lib.mesh import rbx

META = dict(
    id='loafers', name='Loafers', category='shoes', tags=['shoes', 'loafers', 'leather', 'smart'],
    author='room310', licence='CC0-1.0', layer=1,
    channels={'main': dict(label='Leather', default='#7a2433', family='cloth'),
              'sole': dict(label='Sole', default='#1b1512', family='cloth'),
              'accent': dict(label='Strap', default='#d3ab55', family='cloth')},
)


def build(ctx):
    main, sole, accent = ctx.channel('main'), ctx.channel('sole'), ctx.channel('accent')
    legs = ctx.part('legs')
    M = ctx.M_root
    f = foot(ctx)
    b, y0, y1, top = f['base'], f['y0'], f['y1'], f['top']
    length = y1 - y0
    for sx in (-1, 1):
        x0, x1 = foot_x(ctx, sx)
        legs.box('sole%d' % sx, (x0, y0, b), (x1, y1, b + 1.8), sole, M=M)
        legs.box('heel%d' % sx, (x0 + 0.2, y0, b + 1.6), (x1 - 0.2, y0 + length * 0.26, b + 2.8), sole, M=M)
        rbx(legs, 'upper%d' % sx, M, (x0 + 0.1, y0 + 0.2, b + 2.4), (x1 - 0.1, y1, top - 1.4), main, r=2.4, rt=2.8, seg=1)
        legs.box('strap%d' % sx, (x0 + 1.8, y0 + length * 0.50, top - 2.0), (x1 - 1.8, y0 + length * 0.50 + 3.6, top - 0.4), accent, M=M)
