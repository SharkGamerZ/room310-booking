"""Cowboy hat: a wide brim that curls up at the sides, a creased crown and a dark band.

The brim is 66 cm across at the sides and sweeps up 5 cm at its ends and down a little at the front and the back.
The crown is two steps, the upper one narrower, so it reads as pinched. Round 1212 (W20, W20c): the hat no longer hides the hair,
which sits inside the crown (now 9 cm over the head top) and shows under the brim; the band sits high on the crown, where the brim does not hide it; tall or bulky hair does not fit and is listed in `conflicts`.
Channel `main` is the felt, `band` the band.
"""

import math

from lib.funkit import brim, head_box
from lib.hairfit import COWBOY

META = dict(
    id='fun-cowboy-hat', name='Cowboy hat', category='hat', tags=['cowboy', 'western', 'wide-brim', 'fun'],
    author='room310', licence='CC0-1.0', layer=2, conflicts=COWBOY,
    channels={'main': dict(label='Felt', default='#4a3d36', family='cloth'),
              'band': dict(label='Band', default='#e9d08a', family='cloth')},
)


def build(ctx):
    h1, hw, hd, shh = ctx.h1, ctx.hw, ctx.hd, ctx.shh
    M = ctx.M_head
    head = ctx.part('head')
    main, band = ctx.channel('main'), ctx.channel('band')
    head_box(ctx, head, 'crown', M, main, 4.4, h1 - 9.0, h1 + 9.0, seg=1, extra=-3.5)
    head_box(ctx, head, 'top', M, main, 2.2, h1 + 8.2, h1 + 14.0, seg=1, extra=-3.5, rt=2.2)
    head_box(ctx, head, 'band', M, band, 5.1, h1 - 3.4, h1 + 1.6, seg=1, top=False, extra=-3.5)
    brim(head, 'brim', M, main, (hw / 2 + 4.2, hd / 2 + 4.2, 9.5 * shh + 4.2 - 3.5), (hw / 2 + 12.0, hd / 2 + 10.0, 16.0),
         h1 - 6.0, lambda az: h1 - 7.8 + 10.0 * math.cos(az) ** 2 - 1.2 * math.sin(az) ** 2, thick=1.2, n=16)
