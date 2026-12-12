"""Clown puffs: two huge round bunches of hair over the ears, a ring of hair round the back and a bald top with a
single curl.

Each puff is a cluster of three faceted balls 18 to 27 cm across, so from the front the head has a wide round shape
with a bare, shiny crown between. The ring round the nape and the curl on top stay on when a hat is worn only on the
curl (the curl is `hair-crown`); the puffs always stay. Channel `main` is the hair.
"""

from lib.funkit import spike
from lib.hairshell import Skull, band

META = dict(
    id='fun-clown-puff', name='Clown puffs', category='hair', tags=['puffs', 'clown', 'fun'],
    author='room310', licence='CC0-1.0', layer=1,
    channels={'main': dict(label='Hair', default='#e0384a', family='hair')},
)

RING_LO = [(55, 0.560), (75, 0.440), (100, 0.380), (130, 0.330), (180, 0.300)]
RING_HI = [(55, 0.640), (75, 0.600), (100, 0.600), (130, 0.560), (180, 0.540)]


def build(ctx):
    S = Skull(ctx)
    u, h0, hh, h1, M = S.u, S.h0, S.hh, S.h1, ctx.M_head
    hair = ctx.channel('main')
    dark = ctx.channel('main', 'd1')
    crown = ctx.part('head', tag='hair-crown')
    shell = ctx.part('head')
    band(shell, 'ring', hair, M, S, lambda a: S.table(RING_LO, abs(a)), lambda a: S.table(RING_HI, abs(a)), gap=1.6, d0=55.0)
    zc = h0 + 0.70 * hh
    for sx in (-1, 1):
        x = sx * (ctx.hw / 2 + 9.0)
        shell.lump('puff%d' % sx, (x, 0.0, zc), 1.0, hair, M=M, scale=(13.5, 13.5, 14.0))
        shell.lump('puffb%d' % sx, (x - sx * 2.0, -8.0, zc + 9.0), 1.0, dark, M=M, scale=(9.5, 9.5, 9.5))
        shell.lump('puff-f%d' % sx, (x - sx * 2.0, 8.0, zc - 8.0), 1.0, hair, M=M, scale=(9.0, 9.0, 9.0))
    # one curl on the bald crown
    spike(crown, 'curl', hair, M, (0.0, 3.0, h1 - 2.5), (0.0, 0.40, 1.0), 14.0, 4.0, sag=3.0, sides=6)
