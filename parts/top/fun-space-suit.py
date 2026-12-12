"""Space suit: a white flight suit with a chest control panel, an orange collar ring, belt and shoulder stripe, and long sleeves ending in gloves.

The torso block is white with a dark chest panel carrying three blinking lights, an orange band at the chest and one at
the belt, a fat collar ring round the neck (the head sits in it like a helmet seal) and long sleeves that end in coloured
gloves (the hands are part of this top, so they take the `glove` colour, not the skin). Channels: `main` the suit, `accent`
the stripes and the collar ring, `panel` the control panel, `light` the lights, `glove` the gloves.
"""

from lib.bands import rrect_band
from lib.sleeves import sleeved_arms

META = dict(
    id='fun-space-suit', name='Space suit', category='top', tags=['suit', 'costume', 'space', 'long-sleeve', 'fun'],
    author='room310', licence='CC0-1.0', layer=1, patterns=['plain'],
    channels={'main': dict(label='Suit', default='#eceae4', family='cloth'),
              'accent': dict(label='Stripes and collar', default='#f0652a', family='cloth'),
              'panel': dict(label='Panel', default='#2a2e3a', family='cloth'),
              'light': dict(label='Lights', default='#3fd16a', family='cloth'),
              'glove': dict(label='Gloves', default='#f0652a', family='cloth')},
)


def build(ctx):
    t0, t1, tw, td = ctx.t0, ctx.t1, ctx.tw, ctx.td
    main, accent, panel, light, glove = (ctx.channel(n) for n in ('main', 'accent', 'panel', 'light', 'glove'))
    torso = ctx.part('torso')
    M = ctx.M_torso
    torso.box('suit', (-tw / 2, -td / 2, t0), (tw / 2, td / 2, t1), main, M=M, rv=3, rt=3, seg=1)
    rrect_band(torso, 'collar', M, accent, tw / 2 + 1.0, td / 2 + 1.0, 4.0, t1 - 1.2, t1 + 4.6, lip=0, n=16)
    rrect_band(torso, 'chest-stripe', M, accent, tw / 2 + 0.4, td / 2 + 0.4, 3.4, t1 - 12.5, t1 - 9.0, lip=0, n=16)
    rrect_band(torso, 'belt', M, accent, tw / 2 + 0.4, td / 2 + 0.4, 3.4, t0 + 2.0, t0 + 5.6, lip=0, n=16)
    torso.box('panel', (-6.4, td / 2 + 0.2, t1 - 21.5), (6.4, td / 2 + 0.8, t1 - 14.0), panel, M=M, rv=0.8, seg=1)
    for k, x in enumerate((-3.6, 0.0, 3.6)):
        torso.box('light%d' % k, (x - 1.0, td / 2 + 0.7, t1 - 19.8), (x + 1.0, td / 2 + 1.0, t1 - 17.8), light if k != 1 else accent, M=M)
    sleeved_arms(ctx, sleeve=main, hem=accent, bare=glove, skin=glove, short=None)
