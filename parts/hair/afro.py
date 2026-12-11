"""Afro: a big round cloud of curls standing well off the head, set back from the brow.

Round 1211b: the smooth ellipsoid of round 1211 read as a helmet. Now `hairclump.cloud` builds the ball out of
staggered bumps (the outline is scalloped, every bump has a lit and a shaded facet, so it reads as tight curls at
room size) and its centre sits behind the head, so the front edge rises from the brow instead of overhanging it like
a visor. 11 cm off the skull at the sides, 4 cm at the brow, 15 cm over the crown (inside the 16 cm limit). The
wavy hairline row round the ears and the nape is always shown; the rest is `hair-crown` (a cap hides it).
Channel `main` is the hair, its dark tone the lining under the hairline.
"""

from lib.hairclump import cloud
from lib.hairshell import Skull

META = dict(
    id='afro', name='Afro', category='hair', tags=['round', 'afro', 'big', 'curly'],
    author='room310', licence='CC0-1.0', layer=1,
    channels={'main': dict(label='Hair', default='#2c211b', family='hair')},
)

# hairline height (fraction of the head) by |azimuth|: at the brow in front, round the ears, low at the nape
EDGE = [(0, 0.810), (30, 0.800), (46, 0.770), (58, 0.680), (72, 0.590),
        (90, 0.520), (115, 0.440), (150, 0.380), (180, 0.360)]


def build(ctx):
    S = Skull(ctx)
    u, h0, hh, h1, M = S.u, S.h0, S.hh, S.h1, ctx.M_head
    cloud(ctx.part('head'), ctx.part('head', tag='hair-crown'), 'cloud', ctx.channel('main'), M, S,
          lambda a: S.table(EDGE, abs(a)), ax=S.hw / 2 + 10.5, ay=S.hd / 2 + 7.5, yc=-3.2,
          z_top=h1 + 12.2 * u, zc=h0 + 0.56 * hh, n=22, amp=3.0, wave=1.6,
          dark=ctx.channel('main', 'd1'))
