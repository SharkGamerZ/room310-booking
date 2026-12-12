"""Fringe bob: a blunt chin-length bob with a heavy straight fringe down to the brows.

A round cap (`hairc.bowl`, 2.6 cm off the skull) with combed strands. A thick blunt fringe (`hairc.fringe`) hangs
across the whole forehead to just above the brows, with a dark cut face under its edge so the line reads from the
room camera. The sides fall to the chin in a straight cut, a little longer at the front than at the back (an
A-line), flaring 5 cm out from the skull, with a dark under-layer at the hem. Unlike `bob` (pointed fringe and
pointed locks) every edge here is a nearly straight cut. The cap and the fringe are `hair-crown` (a cap hides them;
a headband hides the fringe too, see `hair-fringe`); the curtain is always shown. Channel `main` is the hair, its
dark tone the cut faces.
"""

from lib.hairc import Bowl, bowl, fringe
from lib.hairclump import ridges, strand_curtain
from lib.hairshell import Skull

META = dict(
    id='fringe-bob', name='Fringe bob', category='hair', tags=['medium', 'bob', 'fringe', 'blunt'],
    author='room310', licence='CC0-1.0', layer=1,
    channels={'main': dict(label='Hair', default='#5c3a26', family='hair')},
)

EDGE = [(0, 0.800), (30, 0.800), (46, 0.780), (58, 0.720), (70, 0.670),
        (90, 0.640), (115, 0.610), (150, 0.580), (180, 0.570)]
# the cut: chin length at the front of the sides, a little shorter at the back
HEM = [(56, 0.560), (66, 0.140), (90, 0.110), (130, 0.170), (180, 0.190)]


def build(ctx):
    S = Skull(ctx)
    u, h0, hh, h1, M = S.u, S.h0, S.hh, S.h1, ctx.M_head
    hair = ctx.channel('main')
    inner = ctx.channel('main', 'd1')
    crown = ctx.part('head', tag='hair-crown')
    band = ctx.part('head', tag='hair-fringe')
    shell = ctx.part('head')

    B = Bowl(S, h1 + 4.0 * u, gap=2.6, p=2.3, z_round=h0 + 0.55 * hh, vpow=1.9, clear=1.4)
    bowl(crown, 'cap', hair, M, B, lambda a: S.table(EDGE, abs(a)), n=20,
         bulge=ridges(20, 2.0, h0 + 0.5 * hh, B.z_top))
    fringe(band, 'fringe', hair, M, B, 62.0, lambda a: S.table(EDGE, a) + 1.0,
           lambda a: h0 + (0.615 + 0.0016 * a) * hh, 1.2, na=14, ridge=1.2, tooth=1.6)
    top = lambda a: S.table(EDGE, a) - 0.2 * u
    strand_curtain(shell, 'curtain', hair, M, S, lambda a: S.table(HEM, a), top, 2.6, 6.0, d0=56.0, na=22, rows=5,
                   ridge=2.4, tooth=1.4, p=2.3)
    strand_curtain(shell, 'under', inner, M, S, lambda a: S.table(HEM, a) - 0.4, lambda a: S.table(HEM, a) + 8.0,
                   2.4, 4.4, d0=56.0, na=22, rows=2, ridge=0.0, tooth=0.0, p=2.3)
