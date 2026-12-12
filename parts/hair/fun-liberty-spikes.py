"""Liberty spikes: a fan of seven spikes standing up from the crown, ear to ear, sides shaved, tips in a second colour.

Each spike is a tapering rope 12.5 to 16.8 cm long leaning outward up to 62 degrees (the lower part in the hair colour, top
third in the tip colour), so from the front or the back it is a crown of rays and from the side a single blade. The sides are a thin scalp
veil (`shade` tone `v2`). The spikes and the veil over the crown are `hair-crown` (a cap hides them); the nape stays.
Channel `main` is the hair, `tip` the tips, `shade` the shaved sides.
"""

import math

from lib.funkit import spike
from lib.hairshell import Skull, band, dome

META = dict(
    id='fun-liberty-spikes', name='Liberty spikes', category='hair', tags=['spikes', 'punk', 'shaved', 'fun'],
    author='room310', licence='CC0-1.0', layer=1,
    channels={'main': dict(label='Hair', default='#2c211b', family='hair'),
              'tip': dict(label='Tips', default='#e8508f', family='hair'),
              'shade': dict(label='Shaved sides', default='#e8b592', family='skin')},
)

STUBBLE = [(0, 0.830), (32, 0.826), (46, 0.806), (54, 0.740), (64, 0.690),
           (90, 0.640), (105, 0.600), (120, 0.500), (150, 0.400), (180, 0.360)]
LOW = [(60, 0.700), (75, 0.600), (90, 0.540), (120, 0.400), (150, 0.320), (180, 0.280)]


def build(ctx):
    S = Skull(ctx)
    u, h0, hh, h1, M = S.u, S.h0, S.hh, S.h1, ctx.M_head
    veil = 'ch:shade:v2'
    hair, tip = ctx.channel('main'), ctx.channel('tip')
    crown = ctx.part('head', tag='hair-crown')
    shell = ctx.part('head')
    dome(crown, 'veil', veil, M, S, lambda a: S.table(STUBBLE, abs(a)), h1 + 0.45 * u, gap=0.45, taper=2.0,
         rings=(0.0, 0.34, 0.68, 0.92, 0.985))
    band(shell, 'sides', veil, M, S, lambda a: S.table(LOW, abs(a)), lambda a: S.table(STUBBLE, abs(a)) - 0.2 * u, gap=0.3)
    # a fan of seven spikes in the plane across the head (ear to ear), each leaning outward from the crown;
    # the lower two thirds are hair, the last third the tip colour: (x on the crown, lean in degrees, length, base radius)
    fan = ((-13.5, -62, 12.5), (-9.0, -42, 14.5), (-4.5, -21, 16.0), (0.0, 0, 16.8), (4.5, 21, 16.0), (9.0, 42, 14.5), (13.5, 62, 12.5))
    for k, (x, lean, length) in enumerate(fan):
        a = math.radians(lean)
        d = (math.sin(a), 0.0, math.cos(a))
        z = S.top_z(0.0) - 1.4 - 0.014 * x * x
        base = (x, 0.0, z)
        spike(crown, 'spike%d' % k, hair, M, base, d, length, 3.9, sides=5, stations=3)
        t0 = 0.5
        tb = (x + d[0] * length * t0, 0.0, z + d[2] * length * t0)
        spike(crown, 'tip%d' % k, tip, M, tb, d, length * (1.0 - t0) + 0.2, 3.9 * (1.0 - t0) + 0.35, sides=5, stations=2)
