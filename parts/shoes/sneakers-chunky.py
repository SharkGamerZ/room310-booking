"""Chunky sneakers: an oversized trainer on a stacked double sole, wider and longer than any other shoe.

A low white upper with a blue toe cap sits on a flat sole and a coloured midsole; the whole shoe is 1.2 cm wider
and 3 cm longer than `sneakers-low`. Channel `main` is the upper, `sole` the outsole, `accent` the midsole and
toe cap.
"""

from lib.lowerkit import foot, foot_x
from lib.mesh import rbx

META = dict(
    id='sneakers-chunky', name='Chunky sneakers', category='shoes', tags=['sneakers', 'chunky', 'casual'],
    author='room310', licence='CC0-1.0', layer=1,
    channels={'main': dict(label='Upper', default='#dedbd0', family='cloth'),
              'sole': dict(label='Outsole', default='#f2f0ea', family='cloth'),
              'accent': dict(label='Midsole and cap', default='#3f6fb4', family='cloth')},
)


def build(ctx):
    main, sole, accent = ctx.channel('main'), ctx.channel('sole'), ctx.channel('accent')
    legs = ctx.part('legs')
    M = ctx.M_root
    f = foot(ctx)
    b, y0, y1, top = f['base'], f['y0'], f['y1'], f['top']
    for sx in (-1, 1):
        x0, x1 = foot_x(ctx, sx, inner=0.4, outer=1.6)
        legs.box('sole%d' % sx, (x0, y0 - 1.2, b), (x1, y1 + 1.6, b + 2.2), sole, M=M)
        rbx(legs, 'mid%d' % sx, M, (x0 + 0.1, y0 - 1.0, b + 2.0), (x1 - 0.1, y1 + 1.4, b + 4.2), accent, r=1.8, rt=0, seg=1)
        rbx(legs, 'upper%d' % sx, M, (x0 + 0.5, y0 - 0.4, b + 4.0), (x1 - 0.5, y1 + 0.6, top + 2.6), main, r=2.8, rt=3.2, seg=1)
        legs.box('cap%d' % sx, (x0 + 0.3, y1 - 4.6, b + 4.2), (x1 - 0.3, y1 + 0.9, b + 7.2), accent, M=M)
