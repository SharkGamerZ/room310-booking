"""Mohawk: a tall strip of spiked hair from the forehead over the crown to the nape, sides shaved.

The crest is a ridge swept along the skull's own outline in the sagittal plane, 1.5 cm off it and
sunk into the scalp so it never floats. It is about 10 cm wide at the base (a quarter of the head)
with a flat top, 8 head units tall over the crown, with seven spikes on its top edge, so it reads as a
bold strip from the front and from the back, not as a crack. The sides are shaved: a thin shell (channel `shade`,
tone `v2`: the hair colour mixed into the wearer's skin) follows the skull. The front flap over the forehead is
`hair-fringe`, the crest and the stubble over the crown are `hair-crown`, the nape tip and the
stubble round the ears are always shown. Channel `main` is the hair.
"""

import math

from lib.hairshell import Skull, dome, band

META = dict(
    id='mohawk', name='Mohawk', category='hair', tags=['mohawk', 'crest', 'shaved'],
    author='room310', licence='CC0-1.0', layer=1,
    channels={'main': dict(label='Hair', default='#211a17', family='hair'),
              'shade': dict(label='Shaved sides', default='#e8b592', family='skin')},
)

STUBBLE = [(0, 0.830), (32, 0.826), (46, 0.806), (54, 0.740), (64, 0.690),
           (90, 0.640), (105, 0.600), (120, 0.500), (150, 0.400), (180, 0.360)]
LOW = [(60, 0.700), (75, 0.600), (90, 0.540), (120, 0.400), (150, 0.320), (180, 0.280)]


def build(ctx):
    hw, hd, h0, hh, h1, u = ctx.hw, ctx.hd, ctx.h0, ctx.hh, ctx.h1, ctx.shh
    S = Skull(ctx)
    M = ctx.M_head
    c = ctx.channel('main')
    stub = 'ch:shade:v2'
    crown = ctx.part('head', tag='hair-crown')
    fringe = ctx.part('head', tag='hair-fringe')
    shell = ctx.part('head')
    o = 1.5
    r_top = 8.5 * u
    cy, cz = hd / 2 - r_top, h1 - r_top
    R = r_top + o
    z_front = h0 + hh * 0.815
    t0 = math.asin(min(1.0, max(0.0, (z_front - cz) / R)))

    # the centre line over the skull: (y, z) in the person frame
    path = [(cy + R * math.cos(t), cz + R * math.sin(t))
            for t in (t0, 0.25, 0.55, 0.85, 1.15, 1.40, 1.5708)]
    for y in (6.5, 3.2, 0.0, -3.2, -6.5):
        path.append((y, h1 + o))
    for t in (1.40, 1.15, 0.85, 0.55, 0.25, t0):
        path.append((-cy - R * math.cos(t), cz + R * math.sin(t)))
    path.append((-hd / 2 - o, cz - 1.2 * u))
    path.append((-hd / 2 - o, h0 + hh * 0.46))
    ns = len(path)

    # height over the scalp and half width at the base per station: tallest and widest over the crown
    heights = [1.5, 3.0, 4.4, 5.6, 6.6, 7.4, 7.9,
               8.1, 8.2, 8.3, 8.2, 8.1,
               7.8, 7.2, 6.2, 5.0, 3.8, 2.6,
               1.8, 1.2]
    widths = [3.2, 3.8, 4.4, 4.8, 5.1, 5.2, 5.2,
              5.2, 5.2, 5.2, 5.2, 5.2,
              5.1, 4.9, 4.6, 4.2, 3.8, 3.4,
              3.0, 2.6]
    sink = 2.4
    # flat-topped section: base corners sunk into the scalp, a 62% wide flat top
    profile = ((-1.0, 0.0), (-0.88, 0.80), (-0.62, 1.0), (0.62, 1.0), (0.88, 0.80), (1.0, 0.0))

    rings, tops = [], []
    for i in range(ns):
        y, z = path[i]
        y0, z0 = path[max(0, i - 1)]
        y1, z1 = path[min(ns - 1, i + 1)]
        ty, tz = y1 - y0, z1 - z0
        tl = math.hypot(ty, tz) or 1.0
        ny, nz = tz / tl, -ty / tl
        h, w = heights[i] * u, widths[i] * u
        ring = []
        for fx, fh in profile:
            off = -sink if fh == 0.0 else h * fh
            ring.append((fx * w, y + ny * off, z + nz * off))
        rings.append(ring)
        tops.append((y + ny * h, z + nz * h))

    def strip(target, rows, name):
        target.tube(name, [rings[r] for r in rows], c, M=M, closed=False, caps=True)

    strip(fringe, list(range(0, 3)), 'front')
    strip(crown, list(range(2, 19)), 'crest')
    strip(shell, list(range(18, ns)), 'nape')

    # spikes on the top edge: tall sharp cones, alternating heights
    for k, i in enumerate((3, 5, 7, 9, 11, 13, 15)):
        ty_, tz_ = tops[i]
        h = (2.0 if k % 2 == 0 else 2.8) * u
        crown.cyl('spike%d' % k, (0.0, ty_, tz_ - 0.5 * u), 2.0 * u, h, c, M=M, seg=4, r2=0.15 * u)

    # shaved sides: a thin stubble shell round the skull, below and beside the crest
    dome(crown, 'stubble', stub, M, S, lambda a: S.table(STUBBLE, abs(a)), h1 + 0.45 * u, gap=0.45,
         taper=2.0, rings=(0.0, 0.34, 0.68, 0.92, 0.985))
    band(shell, 'sides', stub, M, S, lambda a: S.table(LOW, abs(a)),
         lambda a: S.table(STUBBLE, abs(a)) - 0.2 * u, gap=0.3)
