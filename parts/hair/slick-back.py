"""Slick back: smooth and glossy, the forehead bare, the hair combed back into a long swept tail at the nape.

The cap hugs the skull (1.1 cm off it, bevels concentric with the head's own, 9.5 head units vertical and 8.5 on
top) and is nearly flat. The front hairline is set far back (a high forehead) with a soft widow's peak. One broad
light sheen runs back down the middle of the crown. A tapered tail of hair sweeps back from the crown and hangs
past the nape, so from the side and from behind the silhouette has a clear backward overhang no other short style
has. The cap, the sheen and the tail are `hair-crown`; the cropped sides are always shown. Channel `main` is the
hair, its light tone the sheen.
"""

from lib.hairshell import Skull, band, dome, loaf

META = dict(
    id='slick-back', name='Slick back', category='hair', tags=['short', 'slicked', 'swept'],
    author='room310', licence='CC0-1.0', layer=1,
    channels={'main': dict(label='Hair', default='#211a18', family='hair')},
)

EDGE = [(0, 0.950), (18, 0.962), (34, 0.935), (46, 0.875), (56, 0.800), (66, 0.725),
        (90, 0.690), (105, 0.640), (120, 0.470), (150, 0.250), (180, 0.150)]
LOW = [(60, 0.790), (75, 0.640), (90, 0.570), (120, 0.380), (150, 0.215), (180, 0.120)]
RINGS = (0.0, 0.16, 0.34, 0.54, 0.72, 0.86, 0.95, 0.99)


def build(ctx):
    S = Skull(ctx)
    u, h1, M = S.u, S.h1, ctx.M_head
    hair = ctx.channel('main')
    sheen = ctx.channel('main', 'l1')
    crown = ctx.part('head', tag='hair-crown')
    shell = ctx.part('head')
    z_top = h1 + 1.0 * u
    gap = 1.1

    dome(crown, 'cap', hair, M, S, lambda a: S.table(EDGE, abs(a)), z_top, gap=gap, taper=6.0, rings=RINGS)

    # the sheen: one broad light stripe over the middle of the crown, from the peak to the back
    def top(y):
        return z_top if abs(y) <= 6.5 * u else S.top_z(y) + gap

    run = [(y, top(y) + 0.25, top(y) - 1.0, 3.4 * u) for y in (9.0 * u, 3.0 * u, -3.0 * u, -9.0 * u)]
    loaf(crown, 'sheen', sheen, M, run, sides=4)

    # the tail: hair swept back off the crown, overhanging the nape and hanging behind the neck
    back = S.hd / 2
    tail = [(-3.0 * u, z_top - 0.2, z_top - 2.4 * u, 11.0 * u),
            (-back + 1.0, h1 - 1.0 * u, h1 - 6.5 * u, 11.6 * u),
            (-back - 2.4, h1 - 7.5 * u, h1 - 14.5 * u, 10.6 * u),
            (-back - 3.0, h1 - 14.5 * u, h1 - 19.5 * u, 8.0 * u)]
    loaf(crown, 'tail', hair, M, tail, sides=8)

    band(shell, 'nape', hair, M, S, lambda a: S.table(LOW, abs(a)), lambda a: S.table(EDGE, abs(a)) - 0.2 * u,
         gap=gap - 0.15)
