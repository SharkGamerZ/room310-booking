"""Buzz cut: almost no volume, the bare skull shows through, a soft shadow marks the hairline.

Two thin skins that follow the skull (concentric with the head's own 9.5 / 8.5 head-unit bevels). The
inner one is the scalp shadow, the hair colour mixed into the wearer's skin (channel `shade`, tone `v2`), a little
larger than the hair so the shaved scalp shows as a soft tinted fade round the whole hairline and down the nape. The outer one
is the stubble itself in the hair colour, only 0.5 cm off the head and 0.2 head units high at the top,
so the head keeps its own round shape. Both are `hair-crown` (a cap hides them), the fade at the nape
is always shown. Channel `main` is the hair colour.
"""

from lib.hairshell import Skull, dome, band

META = dict(
    id='buzz', name='Buzz cut', category='hair', tags=['short', 'buzz'],
    author='room310', licence='CC0-1.0', layer=1,
    channels={'main': dict(label='Hair', default='#221c1c', family='hair'),
              'shade': dict(label='Scalp', default='#e8b592', family='skin')},
)

# hair hairline, and the lower scalp-shadow line (fraction of the head height by |azimuth|)
EDGE = [(0, 0.835), (32, 0.832), (46, 0.810), (54, 0.748), (64, 0.700),
        (90, 0.672), (105, 0.640), (120, 0.545), (150, 0.440), (180, 0.405)]
SHADOW = [(0, 0.775), (32, 0.772), (46, 0.745), (54, 0.685), (64, 0.640),
          (90, 0.600), (105, 0.560), (120, 0.440), (150, 0.320), (180, 0.275)]
RINGS = (0.0, 0.30, 0.62, 0.86, 0.985)


def build(ctx):
    S = Skull(ctx)
    u, M = S.u, ctx.M_head
    hair = ctx.channel('main')
    shadow = 'ch:shade:v2'
    crown = ctx.part('head', tag='hair-crown')
    shell = ctx.part('head')

    z_top = S.h1 + 0.45 * u
    dome(crown, 'shadow', shadow, M, S, lambda a: S.table(SHADOW, abs(a)), z_top, gap=0.45,
         taper=2.0, rings=RINGS)
    dome(crown, 'cap', hair, M, S, lambda a: S.table(EDGE, abs(a)), z_top, gap=0.7,
         taper=2.0, rings=RINGS)
    # the fade down the nape and round the ears, below the shadow line: always shown
    band(shell, 'nape', shadow, M, S, lambda a: S.table([(60, 0.62), (90, 0.46), (120, 0.30),
                                                          (150, 0.20), (180, 0.17)], abs(a)),
         lambda a: S.table(SHADOW, abs(a)), gap=0.30)
