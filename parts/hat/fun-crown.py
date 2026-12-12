"""Gold crown: a band round the top of the head with six tall points, each tipped with a gem.

Sits on the hair (it does not hide it): the band is 32 cm wide, the points are 6 to 8 cm tall, the gems are
2.6 cm cubes. Channel `metal` is the gold, `gem` the stones.
"""

from lib.bands import rrect_band
from lib.funkit import cone

import math
from lib.hairfit import SUNK_BY_BULK

META = dict(
    id='fun-crown', name='Gold crown', category='hat', tags=['crown', 'royal', 'fun'],
    author='room310', licence='CC0-1.0', layer=2, conflicts=SUNK_BY_BULK,
    channels={'metal': dict(label='Metal', default='#e8b930', family='frame'),
              'gem': dict(label='Gems', default='#d6284a', family='cloth')},
)


def build(ctx):
    h1 = ctx.h1
    M = ctx.M_head
    head = ctx.part('head')
    metal, gem = ctx.channel('metal'), ctx.channel('gem')
    a, b, r = 15.6, 13.8, 7.0
    z0, z1 = h1 - 1.2, h1 + 5.2
    rrect_band(head, 'band', M, metal, a, b, r, z0, z1, lip=0, n=20)
    # six points on the band: tall at the front and back, shorter at the sides
    for k, (az, tall) in enumerate(((90.0, 8.4), (30.0, 6.4), (150.0, 6.4), (270.0, 8.4), (210.0, 6.4), (330.0, 6.4))):
        x = (a - 1.4) * math.cos(math.radians(az))
        y = (b - 1.4) * math.sin(math.radians(az))
        cone(head, 'spike%d' % k, M, metal, (x, y, z1 - 0.4), 3.4, 0.9, tall, seg=4)
        head.box('gem%d' % k, (x - 1.3, y - 1.3, z1 + tall - 0.6), (x + 1.3, y + 1.3, z1 + tall + 2.0), gem, M=M)
