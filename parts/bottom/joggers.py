"""Joggers: roomy thighs that taper into ribbed cuffs, a puff of cloth above the shoe and a drawstring waist.

The `bottom` part owns the legs. The leg is wide at the thigh, narrow at the shin and bunches into a
puff above a tight cuff. Channel `main` is the cloth, `accent` the ribbed cuff and the waistband.
"""

from lib.lowerkit import leg_box

META = dict(
    id='joggers', name='Joggers', category='bottom', tags=['trousers', 'sport', 'casual', 'joggers'],
    author='room310', licence='CC0-1.0', layer=1, patterns=['plain'],
    channels={'main': dict(label='Cloth', default='#6d7078', family='cloth'),
              'accent': dict(label='Cuff', default='#dcdad2', family='cloth')},
)


def build(ctx):
    main, accent = ctx.channel('main'), ctx.channel('accent')
    legs = ctx.part('legs')
    M = ctx.M_root
    td, s, t0, tw = ctx.td, ctx.s, ctx.t0, ctx.tw
    for sx in (-1, 1):
        base = ctx.leg_x(sx)
        if ctx.seated:
            leg_box(legs, 'thigh%d' % sx, M, sx, base, -td / 2 - 0.6, td / 2 + 23.4 * s, 39.4, 51.0, main, inner=0.2, outer=1.6)
            leg_box(legs, 'shin%d' % sx, M, sx, base, td / 2 + 13.8 * s, td / 2 + 21.4 * s, 17, 42, main, inner=-1.6, outer=-1.2)
            leg_box(legs, 'puff%d' % sx, M, sx, base, td / 2 + 11.4 * s, td / 2 + 24.2 * s, 11.6, 22, main, inner=0.6, outer=3.0, r=2.2)
            leg_box(legs, 'cuff%d' % sx, M, sx, base, td / 2 + 14.0 * s, td / 2 + 21.0 * s, 8.6, 12.6, accent, inner=-1.6, outer=-1.2, r=1.0)
        else:
            leg_box(legs, 'thigh%d' % sx, M, sx, base, -td / 2 - 0.2, td / 2 + 0.2, 24, t0 + 2.2, main, inner=0.2, outer=1.6)
            leg_box(legs, 'shin%d' % sx, M, sx, base, -td / 2 + 1.8, td / 2 - 1.8, 10, 25, main, inner=-1.6, outer=-1.2)
            leg_box(legs, 'puff%d' % sx, M, sx, base, -td / 2 - 1.4, td / 2 + 1.4, 10.6, 20, main, inner=0.6, outer=3.0, r=2.2)
            leg_box(legs, 'cuff%d' % sx, M, sx, base, -td / 2 + 2.0, td / 2 - 2.0, 6.0, 11.6, accent, inner=-1.6, outer=-1.2, r=1.0)
    band_z = (46.2, 50.8) if ctx.seated else (t0 - 2.8, t0 + 1.6)
    legs.box('band', (-tw / 2 - 0.9, -td / 2 - 0.9, band_z[0]), (tw / 2 + 0.9, td / 2 + 0.9, band_z[1]), accent, M=M,
             rv=2.6, seg=1)
