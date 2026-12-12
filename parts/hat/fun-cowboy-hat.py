"""Cowboy hat: a wide brim that curls up at the sides, a creased crown and a dark band.

The brim is 66 cm across at the sides and sweeps up 5 cm at its ends and down a little at the front and the back.
The crown is two steps, the upper one narrower, so it reads as pinched. Hides the hair crown. Channel `main` is the
felt, `band` the band.
"""

import math

from lib.funkit import brim, head_box

META = dict(
    id='fun-cowboy-hat', name='Cowboy hat', category='hat', tags=['cowboy', 'western', 'wide-brim', 'fun'],
    author='room310', licence='CC0-1.0', layer=2, hides=['hair-crown'],
    channels={'main': dict(label='Felt', default='#4a3d36', family='cloth'),
              'band': dict(label='Band', default='#c8a24e', family='cloth')},
)


def build(ctx):
    h1, hw, hd, shh = ctx.h1, ctx.hw, ctx.hd, ctx.shh
    M = ctx.M_head
    head = ctx.part('head')
    main, band = ctx.channel('main'), ctx.channel('band')
    head.box('crown', (-12.6, -11.4, h1 - 7.0), (12.6, 11.4, h1 + 6.2), main, M=M, rv=3.6, rt=3.0, seg=1)
    head.box('top', (-10.0, -8.8, h1 + 5.4), (10.0, 8.8, h1 + 10.8), main, M=M, rv=2.6, rt=2.2, seg=1)
    head.box('band', (-13.0, -11.8, h1 - 7.0), (13.0, 11.8, h1 - 3.4), band, M=M, rv=3.8, seg=1)
    brim(head, 'brim', M, main, (hw / 2 + 2.5, hd / 2 + 2.5, 9.5 * shh + 2.5), (hw / 2 + 12.0, hd / 2 + 10.0, 16.0),
         h1 - 6.0, lambda az: h1 - 7.8 + 10.0 * math.cos(az) ** 2 - 1.2 * math.sin(az) ** 2, thick=1.2, n=16)
