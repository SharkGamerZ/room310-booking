"""Heels: a sloping pump on a block heel, the foot tilted so the heel stands 6 cm off the floor.

Seated and standing. The pump is a wedge (high at the ankle, low at the toe) in the shoe colour, the heel a
dark block under the rear, and the ankle above it is skin. Channel `main` is the pump, `accent` the heel and
the thin sole, `skin` the ankle (bound to the character's skin).
"""

from lib.lowerkit import foot, foot_x, wedge

META = dict(
    id='heels', name='Heels', category='shoes', tags=['heels', 'pumps', 'formal'],
    author='room310', licence='CC0-1.0', layer=1,
    channels={'main': dict(label='Pump', default='#b3203d', family='cloth'),
              'accent': dict(label='Heel', default='#1d1b1e', family='cloth'),
              'skin': dict(label='Skin', default='#e8b592', family='skin')},
)


def build(ctx):
    main, accent, skin = ctx.channel('main'), ctx.channel('accent'), ctx.channel('skin')
    legs = ctx.part('legs')
    M = ctx.M_root
    f = foot(ctx)
    b, y0, y1, top = f['base'], f['y0'], f['y1'], f['top']
    lift = 5.8 if ctx.seated else 6.4
    for sx in (-1, 1):
        x0, x1 = foot_x(ctx, sx, inner=0.7, outer=0.5)
        wedge(legs, 'pump%d' % sx, M, main, x0, x1, y0, y1 + 0.4, b + lift, top + 0.4, b + 0.5, b + 3.8)
        wedge(legs, 'sole%d' % sx, M, accent, x0 + 0.2, x1 - 0.2, y0 + 0.2, y1 + 0.5, b + lift - 0.9, b + lift, b, b + 0.7)
        cx = (x0 + x1) / 2
        legs.box('heel%d' % sx, (cx - 2.6, y0 - 0.4, b), (cx + 2.6, y0 + 4.2, b + lift - 0.6), accent, M=M)
        legs.box('ankle%d' % sx, (x0 + 1.6, f['shaft_y'][0] + 0.2, top - 1.6), (x1 - 1.6, f['shaft_y'][1] - 0.2, top + 0.6), skin, M=M)
