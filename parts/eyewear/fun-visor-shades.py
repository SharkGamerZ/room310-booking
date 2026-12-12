"""Visor shades: one tinted band that wraps the whole front of the face, like a ski mask for the eyes.

A single curved strip (a wire with a tall, thin section) runs from one ear round the face to the other, 5.4 cm
tall at the eyes. Reads from every room direction as a coloured stripe across the head. Channel `lens` is the
band, `frame` the two end blocks at the ears.
"""

import math

from lib.funkit import Face, wire

META = dict(
    id='fun-visor-shades', name='Visor shades', category='eyewear', tags=['glasses', 'sunglasses', 'visor', 'fun'],
    author='room310', licence='CC0-1.0', layer=2,
    channels={'lens': dict(label='Visor', default='#35d0e8', family='cloth'),
              'frame': dict(label='Ends', default='#25252c', family='frame')},
)


def build(ctx):
    F = Face(ctx)
    head = ctx.part('head')
    M = ctx.M_head
    a, b, r = F.a, F.b, F.r
    z = F.eye_z + 0.3
    clear = 1.0
    rr = r + clear
    pts = []
    for sx in (-1, 1):
        pass
    # from the left ear, round the left corner, across the front, round the right corner to the right ear
    left = [(-(a + clear), b - r - 3.0, z), (-(a + clear), b - r, z)]
    for deg in (22.0, 45.0, 68.0):
        th = math.radians(deg)
        left.append((-(a - r + rr * math.cos(th)), (b - r) + rr * math.sin(th), z))
    front_y = b + clear
    pts = left + [(-(a - r) + 0.2, front_y, z), ((a - r) - 0.2, front_y, z)] + [(-x, y, zz) for x, y, zz in reversed(left)]
    wire(head, 'visor', M, ctx.channel('lens'), pts, 2.7, 0.55)
    for sx in (-1, 1):
        head.box('end%d' % sx, (sx * (a + clear) - 0.9, b - r - 4.0, z - 2.9), (sx * (a + clear) + 0.9, b - r - 1.0, z + 2.9),
                 ctx.channel('frame'), M=M, rv=0.4, seg=1)
