"""Curly long: a big mass of curls that falls past the shoulders at the back and frames the face at the sides.

`hairclump.cloud` with `wall`: a clumped ellipsoid (staggered bumps, scalloped outline, a lit and a shaded facet per
bump, so it reads as curls at room size) that keeps its full width below the middle and hangs straight down to the
jaw at the sides and 15 cm under the chin line at the back. Its centre sits behind the head, so the front edge rises
from the brow instead of overhanging it. A plain band inside it fills the gap under a hat. The lowest rows (round the
face and down the back) are always shown; the upper rows are `hair-crown` (a cap hides them). Channel `main` is the
hair.
"""

from lib.hairclump import cloud, strand_curtain
from lib.hairshell import Skull

META = dict(
    id='curly-long', name='Curly long', category='hair', tags=['long', 'curly', 'curls', 'big'],
    author='room310', licence='CC0-1.0', source='ai-assisted', layer=1,
    channels={'main': dict(label='Hair', default='#3a261b', family='hair')},
)

# hairline (fraction of the head) by |azimuth|: at the brow in front, down the cheeks, under the chin at the back
EDGE = [(0, 0.800), (30, 0.790), (44, 0.740), (56, 0.520), (68, 0.180), (90, -0.020),
        (120, -0.140), (150, -0.260), (180, -0.300)]
ROWS = (0.0, 0.1, 0.2, 0.31, 0.42, 0.53, 0.64, 0.74, 0.83, 0.9, 0.96, 1.0)


def build(ctx):
    S = Skull(ctx)
    u, h0, hh, h1, M = S.u, S.h0, S.hh, S.h1, ctx.M_head
    cloud(ctx.part('head'), ctx.part('head', tag='hair-crown'), 'cloud', ctx.channel('main'), M, S,
          lambda a: S.table(EDGE, abs(a)), ax=S.hw / 2 + 7.0, ay=S.hd / 2 + 6.0, yc=-1.0,
          z_top=h1 + 7.0 * u, zc=h0 + 0.62 * hh, n=22, rows=ROWS, amp=2.4, wave=1.6, rim_rows=6, wall=True)
    # a plain band inside the cloud from high under a cap down past the ears: under a hat the crown rows go and
    # this band fills the gap between the hat and the curls (else a bald stripe shows)
    strand_curtain(ctx.part('head'), 'band', ctx.channel('main'), M, S, lambda a: h0 + 0.30 * hh,
                   lambda a: h0 + 0.82 * hh, 1.8, 3.0, d0=56.0, na=14, rows=3, ridge=0.0, tooth=0.0, p=2.4)
