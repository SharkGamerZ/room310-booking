"""Slick back: flat and glossy on top with comb lines running back, a high forehead, hair to the nape.

The cap hugs the skull (1.1 cm off it, bevels concentric with the head's own, 9.5 head units
vertical and 8.5 on top), almost flat on top. The front hairline is set far back (the forehead shows),
dipping to a soft widow's peak, and the back hangs low over the nape in a smooth swept tail. A lighter
sheen runs down the middle of the crown and five fine darker comb lines run from the front to the
nape. No fringe. The cap, the sheen and the comb lines are `hair-crown`; the sides and the tail
below it are always shown. Channel `main` is the hair.
"""

from lib.hairshell import Skull, dome, band, loaf

META = dict(
    id='slick-back', name='Slick back', category='hair', tags=['short', 'slicked', 'swept'],
    author='room310', licence='CC0-1.0', layer=1,
    channels={'main': dict(label='Hair', default='#211a18', family='hair')},
)

# the hairline is set back: only a thin rim of the top front is hair, a soft peak in the middle
EDGE = [(0, 0.950), (18, 0.962), (34, 0.935), (46, 0.875), (56, 0.800), (66, 0.725),
        (90, 0.690), (105, 0.640), (120, 0.470), (150, 0.250), (180, 0.150)]
LOW = [(60, 0.790), (75, 0.640), (90, 0.570), (120, 0.380), (150, 0.215), (180, 0.120)]
RINGS = (0.0, 0.16, 0.34, 0.54, 0.72, 0.86, 0.95, 0.99)


def build(ctx):
    S = Skull(ctx)
    u, h1, M = S.u, S.h1, ctx.M_head
    hair = ctx.channel('main')
    sheen = ctx.channel('main', 'l1')
    comb = ctx.channel('main', 'd1')
    crown = ctx.part('head', tag='hair-crown')
    shell = ctx.part('head')
    z_top = h1 + 1.0 * u
    gap = 1.1

    def bulge(s, z):
        # a little extra proud over the back of the head, the swept-back mass
        a = abs(s)
        w = max(0.0, (a - 100.0) / 80.0)
        return 0.0, 2.6 * w

    dome(crown, 'cap', hair, M, S, lambda a: S.table(EDGE, abs(a)), z_top, gap=gap, taper=6.0,
         rings=RINGS, bulge=bulge)

    # the sheen: a broad light stripe over the middle of the crown
    def run(x, y0, y1, drop, half, n=5):
        pts = []
        for k in range(n):
            y = y0 + (y1 - y0) * k / (n - 1)
            top = z_top if abs(y) <= 6.5 * u else S.top_z(y) + gap
            pts.append((y, top + 0.35, top - drop, half))
        return pts

    loaf(crown, 'sheen', sheen, M, run(0.0, 9.0 * u, -11.0 * u, 1.0, 7.0 * u), sides=4)
    # comb lines, front to back
    for k, x in enumerate((-12.0, -9.0, -6.0, -3.0, 3.0, 6.0, 9.0, 12.0)):
        loaf(crown, 'comb%d' % k, comb, M, run(x * u, 9.0 * u, -11.0 * u, 0.9, 0.5 * u, 4), x0=x * u,
             sides=4)

    # the sides and the long swept tail at the nape
    band(shell, 'nape', hair, M, S, lambda a: S.table(LOW, abs(a)),
         lambda a: S.table(EDGE, abs(a)) - 0.2 * u, gap=gap - 0.15)
