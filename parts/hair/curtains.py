"""Curtains: a centre parting with two long front locks that swing out over the temples, ear length at the sides.

A round cap (`hairc.bowl`, 2.2 cm off the skull) with a scalp-coloured parting from the brow over the crown and
strands combed to each side. From the parting two thick locks (`hairc.rope`, flat) sweep down and out over the
corners of the forehead to the cheekbones, so the forehead shows as a V between them and the eyes stay clear.
The sides and the back hang to the middle of the ears in pointed locks. The cap and the front locks are
`hair-crown` (a cap hides them); the side curtain is always shown. Channels: `main` the hair, `shade` the
parting (the wearer's skin mixed toward the hair colour).
"""

from lib.hairc import Bowl, bowl, part_line, rope
from lib.hairclump import ridges, strand_curtain
from lib.hairshell import Skull

META = dict(
    id='curtains', name='Curtains', category='hair', tags=['medium', 'curtains', 'parted', 'fringe'],
    author='room310', licence='CC0-1.0', layer=1,
    channels={'main': dict(label='Hair', default='#5a3b26', family='hair'),
              'shade': dict(label='Parting', default='#e8b592', family='skin')},
)

EDGE = [(0, 0.880), (14, 0.860), (30, 0.800), (46, 0.770), (58, 0.720), (70, 0.680),
        (90, 0.650), (115, 0.610), (150, 0.570), (180, 0.560)]
HEM = [(60, 0.560), (75, 0.440), (95, 0.380), (130, 0.330), (180, 0.300)]
# the front lock: (azimuth, height as a fraction of the head, cm over the cap, half-thickness cm)
WING = [(4, 0.905, 0.6, 1.4), (16, 0.860, 1.6, 1.9), (32, 0.780, 2.4, 2.1), (50, 0.670, 2.8, 2.0),
        (64, 0.560, 2.4, 1.6), (72, 0.470, 1.6, 0.5)]


def build(ctx):
    S = Skull(ctx)
    u, h0, hh, h1, M = S.u, S.h0, S.hh, S.h1, ctx.M_head
    hair = ctx.channel('main')
    crown = ctx.part('head', tag='hair-crown')
    shell = ctx.part('head')

    B = Bowl(S, h1 + 3.0 * u, gap=2.2, p=2.3, z_round=h0 + 0.62 * hh, vpow=2.0, clear=1.2)
    bowl(crown, 'cap', hair, M, B, lambda a: S.table(EDGE, abs(a)), n=20,
         bulge=ridges(20, 1.6, h0 + 0.5 * hh, B.z_top, phase=1))
    part_line(crown, 'parting', 'ch:shade:v1', M, B, S.table(EDGE, 0.0) + 0.3, B.z_top - 6.0, width=2.6, steps=4)
    strand_curtain(shell, 'sides', hair, M, S, lambda a: S.table(HEM, a), lambda a: S.table(EDGE, a) - 0.2 * u,
                   2.2, 3.6, d0=60.0, na=20, rows=4, ridge=1.8, tooth=2.6, p=2.3)
    for sx in (-1, 1):
        pts = [B.point(sx * a, h0 + f * hh, g) for a, f, g, _ in WING]
        rope(crown, 'wing%d' % sx, hair, M, pts, [t for *_, t in WING], sides=6, flat=2.4, side_hint=(0.0, 0.0, 1.0))
