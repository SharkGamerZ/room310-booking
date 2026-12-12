"""Braids: a centre parting and two thick plaits that hang behind the ears down past the jaw.

A round cap (`hairc.bowl`, 2 cm off the skull) with a scalp-coloured centre parting from the brow to the nape,
the hair combed down to each side behind the ears. Each side ends in a plait (`hairc.plait`): five lumps that lean
left and right in two tones of the hair colour, so at room size it reads as a braid and not as a tube, then a tie
in its own colour and a short tuft. The plaits hang just outside the head outline, so they widen the silhouette
from every direction, and stop at the shoulder line, clear of the arms. The cap is `hair-crown` (a cap hides it);
the sides and the plaits are always shown. Channels: `main` the hair, `tie` the bands, `shade` the parting (the
wearer's skin mixed toward the hair colour).
"""

from lib.hairc import Bowl, bowl, part_line, plait, rope
from lib.hairclump import ridges, strand_curtain
from lib.hairshell import Skull

META = dict(
    id='braids', name='Braids', category='hair', tags=['long', 'braids', 'plaits', 'parted'],
    author='room310', licence='CC0-1.0', layer=1,
    channels={'main': dict(label='Hair', default='#6b4428', family='hair'),
              'tie': dict(label='Ties', default='#3f7fb8', family='cloth'),
              'shade': dict(label='Parting', default='#e8b592', family='skin')},
)

EDGE = [(0, 0.835), (30, 0.830), (46, 0.805), (58, 0.730), (70, 0.690),
        (90, 0.650), (115, 0.610), (150, 0.540), (180, 0.520)]
LOW = [(62, 0.700), (80, 0.560), (100, 0.470), (130, 0.400), (180, 0.360)]


def build(ctx):
    S = Skull(ctx)
    u, h0, hh, h1, M = S.u, S.h0, S.hh, S.h1, ctx.M_head
    hair = ctx.channel('main')
    dark = ctx.channel('main', 'd1')
    tie = ctx.channel('tie')
    crown = ctx.part('head', tag='hair-crown')
    shell = ctx.part('head')

    B = Bowl(S, h1 + 2.0 * u, gap=2.0, p=2.3, z_round=h0 + 0.6 * hh, vpow=2.0, clear=1.2)
    bowl(crown, 'cap', hair, M, B, lambda a: S.table(EDGE, abs(a)), n=20, rings=(0.0, 0.2, 0.42, 0.64, 0.82, 0.96),
         bulge=ridges(20, 1.4, h0 + 0.5 * hh, B.z_top, phase=1))
    part_line(crown, 'parting', 'ch:shade:v1', M, B, S.table(EDGE, 0.0) + 0.5, S.table(EDGE, 180.0) + 2.0,
              width=2.6, steps=4)
    strand_curtain(shell, 'sides', hair, M, S, lambda a: S.table(LOW, a), lambda a: S.table(EDGE, a) - 0.2 * u,
                   2.0, 2.8, d0=60.0, na=18, rows=3, ridge=1.4, tooth=1.8, p=2.3)
    for sx in (-1, 1):
        top = (sx * 26.6, -4.0, h0 + 0.52 * hh)
        bot = (sx * 27.4, 0.5, h0 + 1.5)
        plait(shell, 'plait%d' % sx, (hair, dark), M, top, bot, 5, 4.4 * u, lean=0.32, out=(0.0, 1.0, 0.0))
        zt = bot[2] - 1.6
        rope(shell, 'tie%d' % sx, tie, M, [(bot[0], bot[1], zt + 1.0), (bot[0], bot[1], zt - 1.0)],
             [2.0 * u, 2.0 * u], sides=6)
        rope(shell, 'tuft%d' % sx, hair, M, [(bot[0], bot[1], zt - 0.8), (bot[0] + sx * 0.6, bot[1] + 0.4, zt - 3.4),
                                             (bot[0] + sx * 1.0, bot[1] + 0.6, zt - 6.0)],
             [2.0 * u, 2.6 * u, 0.5 * u], sides=5)
