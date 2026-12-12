"""Top knot with chopsticks: a big bun on the crown with two lacquered sticks pushed through it in an X.

A round cap, a fat bun wound as a spiral (`hairclump.coil`, 20 cm across), a tie, and two sticks (tapering flat
wires, 24 cm long) that cross inside the bun and stick out on both sides at different heights. The cap, the bun and
the sticks are `hair-crown` (a cap hides them), the nape stays. Channel `main` is the hair, `stick` the lacquer,
`tip` the ends of the sticks.
"""

from lib.funkit import wire
from lib.hairc import Bowl, bowl
from lib.hairclump import coil, ridges, strand_curtain
from lib.hairshell import Skull

META = dict(
    id='fun-topknot-sticks', name='Top knot with chopsticks', category='hair', tags=['bun', 'updo', 'top-knot', 'sticks', 'fun'],
    author='room310', licence='CC0-1.0', layer=1,
    channels={'main': dict(label='Hair', default='#2c211b', family='hair'),
              'stick': dict(label='Sticks', default='#c62f2f', family='cloth'),
              'tip': dict(label='Tips', default='#e8b930', family='frame'),
              'tie': dict(label='Tie', default='#f3efe6', family='cloth')},
)

EDGE = [(0, 0.850), (30, 0.846), (46, 0.815), (58, 0.740), (70, 0.690),
        (90, 0.650), (115, 0.600), (150, 0.500), (180, 0.470)]
LOW = [(62, 0.720), (80, 0.610), (100, 0.550), (130, 0.440), (180, 0.370)]


def build(ctx):
    S = Skull(ctx)
    u, h0, hh, h1, M = S.u, S.h0, S.hh, S.h1, ctx.M_head
    hair = ctx.channel('main')
    crown = ctx.part('head', tag='hair-crown')
    shell = ctx.part('head')
    B = Bowl(S, h1 + 1.8 * u, gap=2.0, p=2.3, z_round=h0 + 0.6 * hh, vpow=2.0, clear=1.2)
    bowl(crown, 'cap', hair, M, B, lambda a: S.table(EDGE, abs(a)), n=20, bulge=ridges(20, 1.6, h0 + 0.5 * hh, B.z_top))
    strand_curtain(shell, 'nape', hair, M, S, lambda a: S.table(LOW, a), lambda a: S.table(EDGE, a) - 0.2 * u,
                   2.0, 2.6, d0=60.0, na=18, rows=3, ridge=1.6, tooth=2.2, p=2.3)
    x, y = 0.0, -1.0 * u
    z = B.height(x, y)
    crown.cyl('tie', (x, y, z - 1.2 * u), 5.8 * u, 2.6 * u, ctx.channel('tie'), M=M, seg=8)
    coil(crown, 'bun', hair, M, (x, y, z + 1.0 * u), 9.0 * u, 7.0 * u, turns=1.9, stations=12, sides=6, thick=5.2 * u,
         axis_tilt=(0.0, -0.8 * u))
    zb = z + 6.0 * u
    stick, tip = ctx.channel('stick'), ctx.channel('tip')
    for k, (sx, zlo, zhi) in enumerate(((1, 3.0, 13.5), (-1, 4.0, 12.5))):
        a = (-sx * 16.0, 3.0, h1 + zlo)
        b = (sx * 16.5, -3.0, h1 + zhi)
        wire(crown, 'stick%d' % k, M, stick, [a, b], 0.95, 0.95)
        crown.box('tip%d' % k, (b[0] - 1.8, b[1] - 1.8, b[2] - 1.5), (b[0] + 1.8, b[1] + 1.8, b[2] + 1.8), tip, M=M)
