"""Sweatband: a closed band round the head over the forehead and the ears, with a small knot at the back.

Follows the rounded head section (not a flat ring) so it hugs the skull. It lies over the hair (3.8 cm off the skull, so the hair dome stays under it) and
hides `hair-fringe`. Channel `main` is the band, `accent` the knot.
"""

from lib.bands import rrect_band
from lib.hairfit import BAND

META = dict(
    id='sweatband', name='Sweatband', category='headband', tags=['band', 'sport'],
    author='room310', licence='CC0-1.0', layer=2, conflicts=BAND, hides=['hair-fringe'],
    channels={'main': dict(label='Band', default='#d94f3d', family='cloth'),
              'accent': dict(label='Knot', default='#f1ece0', family='cloth')},
)


def build(ctx):
    hw, hd, h0, hh, h1, shh = ctx.hw, ctx.hd, ctx.h0, ctx.hh, ctx.h1, ctx.shh
    M = ctx.M_head
    head = ctx.part('head')
    z0, z1 = h1 - 13.0 * shh, h1 - 6.6 * shh
    g = 3.8
    rrect_band(head, 'band', M, ctx.channel('main'), hw / 2 + g, hd / 2 + g, 9.5 * shh + g - 1.8, z0, z1,
               lip=0.5, n=24)
    zk = (z0 + z1) / 2
    head.box('knot', (-1.8, -hd / 2 - g - 2.4, zk - 1.6), (1.8, -hd / 2 - g + 0.4, zk + 1.6), ctx.channel('accent'),
             M=M, rv=0.6, seg=1)
