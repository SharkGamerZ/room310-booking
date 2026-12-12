"""Beehive: all the hair wound up into one tall cone on the top of the head, with a ribbon at its foot.

A close cap, then a fat spiral (`hairclump.coil`, 2.6 turns) 27 cm across at the base and climbing 13 cm to a small
tip, so every turn is shaded on its own and the cone reads as piled hair. A band round the foot of the cone in a
second colour, two flipped curls at the nape. The cap and the cone are `hair-crown` (a cap hides them), the sides
and the curls stay. Channel `main` is the hair, `ribbon` the band.
"""

from lib.bands import rrect_band
from lib.hairclump import coil
from lib.hairshell import Skull, band, dome

META = dict(
    id='fun-beehive', name='Beehive', category='hair', tags=['tall', 'updo', 'beehive', 'fun'],
    author='room310', licence='CC0-1.0', layer=1,
    channels={'main': dict(label='Hair', default='#5a3a28', family='hair'),
              'ribbon': dict(label='Ribbon', default='#e8508f', family='cloth')},
)

EDGE = [(0, 0.850), (32, 0.846), (46, 0.826), (54, 0.760), (64, 0.704),
        (90, 0.660), (105, 0.620), (120, 0.500), (150, 0.372), (180, 0.334)]
LOW = [(60, 0.760), (75, 0.630), (90, 0.570), (120, 0.400), (150, 0.290), (180, 0.250)]


def build(ctx):
    S = Skull(ctx)
    u, h0, hh, h1, M = S.u, S.h0, S.hh, S.h1, ctx.M_head
    hair = ctx.channel('main')
    dark = ctx.channel('main', 'd1')
    crown = ctx.part('head', tag='hair-crown')
    shell = ctx.part('head')
    dome(crown, 'cap', hair, M, S, lambda a: S.table(EDGE, abs(a)), h1 + 1.6 * u, gap=1.6, taper=2.5)
    coil(crown, 'hive', hair, M, (0.0, -1.5, h1 - 1.0), 11.0, 13.2, turns=2.6, stations=14, sides=6, thick=5.8,
         axis_tilt=(0.0, -1.5))
    rrect_band(crown, 'ribbon', M, ctx.channel('ribbon'), ctx.hw / 2 + 2.6, ctx.hd / 2 + 2.6, 9.5 * u + 2.6,
               h1 - 6.4, h1 - 2.0, lip=0, n=16)
    band(shell, 'nape', hair, M, S, lambda a: S.table(LOW, abs(a)), lambda a: S.table(EDGE, abs(a)) - 0.2 * u, gap=1.4)
    for sx in (-1, 1):
        shell.lump('flip%d' % sx, (sx * 11.0, -hd_back(ctx) - 1.5, h0 + 0.30 * hh), 1.0, dark, M=M, scale=(5.0, 4.4, 5.0))


def hd_back(ctx):
    return ctx.hd / 2
