"""Crew cut (shown as "Flat top"): short upright sides and a tall, flat, squared top with a level front edge.

The cap follows the skull (2.0 cm off it, bevels concentric with the head's own: 9.5 head units
vertical, 8.5 on top), its walls rise almost straight to a flat top 5.6 head units (7 cm) above the head with
crisp square edges, so from the front it reads as a neat box a little wider than the skull. The front edge is one straight
level line over the brows, with a squared step in the middle. The cap is `hair-crown`, the squared
front edge `hair-crown` too (a cap hides it); a tapered nape band below the hairline is always shown. Channel `main`
is the hair; its lighter step lines the tapered sides.
"""

from lib.hairshell import Skull, dome, band

META = dict(
    id='crew', name='Flat top', category='hair', tags=['short', 'crew', 'upright'],
    author='room310', licence='CC0-1.0', layer=1,
    channels={'main': dict(label='Hair', default='#3a2a20', family='hair')},
)

# straight level hairline over the front, a clean step up at the temples, short above the ears
EDGE = [(0, 0.840), (30, 0.840), (44, 0.826), (54, 0.760), (64, 0.704),
        (90, 0.668), (105, 0.630), (120, 0.520), (150, 0.400), (180, 0.360)]
# the tapered sides below it
LOW = [(60, 0.760), (75, 0.636), (90, 0.580), (120, 0.430), (150, 0.320), (180, 0.280)]
RINGS = (0.0, 0.16, 0.34, 0.54, 0.72, 0.86, 0.95, 0.99)


def build(ctx):
    S = Skull(ctx)
    u, M = S.u, ctx.M_head
    hair = ctx.channel('main')
    tapered = ctx.channel('main', 'l1')
    crown = ctx.part('head', tag='hair-crown')
    fringe = ctx.part('head', tag='hair-crown')   # the front lock hides under a cap too, it must not poke through it
    shell = ctx.part('head')

    z_top = S.h1 + 5.6 * u
    dome(crown, 'cap', hair, M, S, lambda a: S.table(EDGE, abs(a)), z_top, gap=2.0, taper=16.0,
         rings=RINGS)

    # the squared front edge above the brows: a clean level bar
    z0 = S.table(EDGE, 0.0)
    fringe.box('front', (-9.5 * u, S.hd / 2 - 1.4, z0 - 0.4 * u), (9.5 * u, S.hd / 2 + 2.3, z0 + 2.2 * u),
               hair, M=M, rv=1.4 * u, rt=0.6 * u, seg=1)

    # the tapered sides and nape under the hairline
    band(shell, 'nape', tapered, M, S, lambda a: S.table(LOW, abs(a)),
         lambda a: S.table(EDGE, abs(a)) - 0.2 * u, gap=1.7)
