"""High ponytail: the hair pulled back and up into one thick tail tied high on the back of the crown.

A round cap (`hairc.bowl`, 2 cm off the skull) combed back with strand ridges, a short nape, and a tie in its own
colour high on the back of the head. The tail springs back out of the tie, arcs over and falls behind the head to
the jaw line, thick in the middle and pointed at the end, with a second darker lock along it so it reads as a
bunch of hair, not a sausage. It hangs 8 to 12 cm behind the head, so it shows beside the head from the front
views and as a long shape from the back; it never touches the back or the shoulders. The cap is `hair-crown`;
the tie and the tail are always shown (a cap sits on the head and the tail comes out behind it). Channel `main`
is the hair, `tie` the band.
"""

from lib.hairc import Bowl, bowl, rope
from lib.hairclump import ridges, strand_curtain
from lib.hairshell import Skull

META = dict(
    id='high-ponytail', name='High ponytail', category='hair', tags=['long', 'ponytail', 'high'],
    author='room310', licence='CC0-1.0', layer=1,
    channels={'main': dict(label='Hair', default='#8a5a2e', family='hair'),
              'tie': dict(label='Tie', default='#d9567a', family='cloth')},
)

EDGE = [(0, 0.840), (30, 0.836), (46, 0.810), (58, 0.735), (70, 0.690),
        (90, 0.650), (115, 0.600), (150, 0.510), (180, 0.480)]
LOW = [(62, 0.720), (80, 0.610), (100, 0.550), (130, 0.440), (180, 0.380)]


def build(ctx):
    S = Skull(ctx)
    u, h0, hh, h1, M = S.u, S.h0, S.hh, S.h1, ctx.M_head
    hair = ctx.channel('main')
    dark = ctx.channel('main', 'd1')
    tie = ctx.channel('tie')
    crown = ctx.part('head', tag='hair-crown')
    shell = ctx.part('head')

    B = Bowl(S, h1 + 2.0 * u, gap=2.0, p=2.3, z_round=h0 + 0.6 * hh, vpow=2.0, clear=1.2)
    bowl(crown, 'cap', hair, M, B, lambda a: S.table(EDGE, abs(a)), n=20,
         bulge=ridges(20, 1.6, h0 + 0.5 * hh, B.z_top))
    strand_curtain(shell, 'nape', hair, M, S, lambda a: S.table(LOW, a), lambda a: S.table(EDGE, a) - 0.2 * u,
                   2.0, 2.6, d0=60.0, na=18, rows=3, ridge=1.6, tooth=2.2, p=2.3)

    zt = h0 + 0.88 * hh
    _, yb, _ = B.point(180.0, zt)
    # the tie: a short thick band whose axis points back out of the head
    rope(shell, 'tie', tie, M, [(0.0, yb + 1.6, zt), (0.0, yb - 2.6, zt + 0.4)], [3.6 * u, 3.6 * u], sides=8)
    # the tail: out of the tie, a short rise, then down behind the head to the jaw line, pointed at the end
    pts = [(0.0, yb - 2.0, zt + 0.4), (0.0, yb - 6.5, zt + 3.6), (0.6, yb - 11.5, zt + 1.0),
           (1.6, yb - 14.0, zt - 7.0), (3.0, yb - 14.0, zt - 16.0), (4.4, yb - 12.0, zt - 25.0),
           (5.4, yb - 9.0, zt - 33.0), (6.0, yb - 6.5, zt - 39.0)]
    radii = [3.8 * u, 5.0 * u, 5.8 * u, 5.8 * u, 5.2 * u, 4.2 * u, 2.6 * u, 0.5 * u]
    rope(shell, 'tail', hair, M, pts, radii, sides=6, flat=0.85, twist=0.25)
    # a darker lock along the outside of the tail, ending higher: the bunch reads as strands of hair
    lock = [(-2.8, yb - 8.0, zt + 3.4), (-3.4, yb - 14.0, zt - 2.0), (-2.6, yb - 17.0, zt - 11.0),
            (-0.6, yb - 16.6, zt - 20.0), (1.6, yb - 14.0, zt - 28.0)]
    rope(shell, 'lock', dark, M, lock, [2.2 * u, 2.8 * u, 2.8 * u, 2.2 * u, 0.4 * u], sides=5)
