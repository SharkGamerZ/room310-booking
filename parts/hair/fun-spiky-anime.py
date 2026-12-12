"""Anime spikes: a close cap with a crown of big swept-back blades, three spikes over the brow and two long locks
that hang beside the cheeks.

Every blade is a tapering rope (`hairc.rope` through `funkit.spike`) 10 to 15 cm long, so the outline from every room
direction is a jagged crest that no other style has. The cap and the blades are `hair-crown` (a cap hides them), the
cheek locks and the nape stay. Channel `main` is the hair.
"""

from lib.funkit import spike
from lib.hairshell import Skull, band, dome

META = dict(
    id='fun-spiky-anime', name='Anime spikes', category='hair', tags=['spiky', 'anime', 'fun'],
    author='room310', licence='CC0-1.0', layer=1,
    channels={'main': dict(label='Hair', default='#2f6fe0', family='hair')},
)

EDGE = [(0, 0.840), (32, 0.836), (46, 0.815), (54, 0.750), (64, 0.695),
        (90, 0.655), (105, 0.615), (120, 0.500), (150, 0.372), (180, 0.336)]
LOW = [(60, 0.750), (75, 0.625), (90, 0.565), (120, 0.400), (150, 0.290), (180, 0.250)]


def build(ctx):
    S = Skull(ctx)
    u, h0, hh, h1, M = S.u, S.h0, S.hh, S.h1, ctx.M_head
    hair = ctx.channel('main')
    crown = ctx.part('head', tag='hair-crown')
    shell = ctx.part('head')
    dome(crown, 'cap', hair, M, S, lambda a: S.table(EDGE, abs(a)), h1 + 0.9 * u, gap=1.2, taper=2.5)
    band(shell, 'nape', hair, M, S, lambda a: S.table(LOW, abs(a)), lambda a: S.table(EDGE, abs(a)) - 0.2 * u, gap=1.0)
    # (x, y, z over the head top, direction, length, base radius): swept back and up, tallest in the middle
    blades = [
        (0.0, 3.0, 0.4, (0.0, -0.55, 0.85), 17.5, 5.8),
        (-8.5, 4.0, -0.2, (-0.45, -0.45, 0.78), 16.5, 5.5),
        (8.5, 4.0, -0.2, (0.45, -0.45, 0.78), 16.5, 5.5),
        (-13.5, -2.0, -3.0, (-0.9, -0.30, 0.45), 15.5, 5.2),
        (13.5, -2.0, -3.0, (0.9, -0.30, 0.45), 15.5, 5.2),
        (-6.0, -9.0, -0.4, (-0.30, -0.9, 0.32), 15.5, 5.2),
        (6.0, -9.0, -0.4, (0.30, -0.9, 0.32), 15.5, 5.2),
        (0.0, -10.5, -2.0, (0.0, -1.0, 0.12), 14.0, 5.2),
        # over the brow: forward and up
        (-6.5, 13.5, -3.0, (-0.25, 0.65, 0.72), 12.0, 4.8),
        (6.5, 13.5, -3.0, (0.25, 0.65, 0.72), 12.0, 4.8),
        (0.0, 15.5, -2.5, (0.0, 0.72, 0.68), 11.0, 4.8),
    ]
    for k, (x, y, dz, d, length, r) in enumerate(blades):
        spike(crown, 'blade%d' % k, hair, M, (x, y, h1 + dz), d, length, r, sides=4)
    # two long locks beside the cheeks (always shown): they start at the temples and hang to the jaw
    for sx in (-1, 1):
        spike(shell, 'lock%d' % sx, hair, M, (sx * 18.6, 11.5, h1 - 13.0), (sx * 0.12, 0.30, -0.95), 18.0, 3.8, sides=4)
