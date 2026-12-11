"""Caesar crop: a short, even cap with a straight fringe cut across the forehead and a faded neck.

The cap hugs the skull (1.2 cm off it, bevels concentric with the head's own, 9.5 head units vertical and 8.5
on top) and is nearly flat. A straight fringe, one level bar of hair, hangs over the forehead above the brows
(clear of the eyes) and is the style's signature at room size. Round the ears and down the nape the sides are
shaved: a thin shell in the hair colour mixed into the wearer's skin (channel `shade`, tone `v2`), so the fade
follows the hair colour. The cap is `hair-crown`, the fringe bar too (a cap hides it, it must not poke through the cap); the shaved
sides are always shown. Channel `main` is the hair.
"""

from lib.hairshell import Skull, band, dome

META = dict(
    id='caesar', name='Caesar crop', category='hair', tags=['short', 'crop', 'fringe', 'fade'],
    author='room310', licence='CC0-1.0', layer=1,
    channels={'main': dict(label='Hair', default='#2b211c', family='hair'),
              'shade': dict(label='Shaved sides', default='#e8b592', family='skin')},
)

EDGE = [(0, 0.790), (30, 0.790), (44, 0.775), (54, 0.730), (64, 0.690),
        (90, 0.640), (110, 0.600), (125, 0.500), (150, 0.390), (180, 0.350)]
LOW = [(60, 0.700), (75, 0.580), (90, 0.510), (120, 0.380), (150, 0.280), (180, 0.240)]
RINGS = (0.0, 0.16, 0.34, 0.54, 0.72, 0.86, 0.95, 0.99)


def build(ctx):
    S = Skull(ctx)
    u, h1, M = S.u, S.h1, ctx.M_head
    hair = ctx.channel('main')
    fade = 'ch:shade:v2'
    crown = ctx.part('head', tag='hair-crown')
    fringe = ctx.part('head', tag='hair-crown')   # the front lock hides under a cap too, it must not poke through it
    shell = ctx.part('head')

    dome(crown, 'cap', hair, M, S, lambda a: S.table(EDGE, abs(a)), h1 + 1.5 * u, gap=1.2, taper=4.0, rings=RINGS)
    # the straight fringe: one level bar over the brows, curved to follow the forehead (3 short boxes)
    z0 = S.table(EDGE, 0.0)
    for k, (x0, x1, dy) in enumerate(((-9.5, -3.2, 0.0), (-3.2, 3.2, 0.5), (3.2, 9.5, 0.0))):
        fringe.box('bar%d' % k, (x0 * u, S.hd / 2 - 0.8 + dy, z0 - 0.7 * u), (x1 * u, S.hd / 2 + 1.7 + dy, z0 + 2.4 * u),
                   hair, M=M, rv=0.9 * u, rb=0.6 * u, seg=1)
    # the shaved sides and the faded neck
    band(shell, 'fade', fade, M, S, lambda a: S.table(LOW, abs(a)), lambda a: S.table(EDGE, abs(a)) - 0.2 * u, gap=0.35)
