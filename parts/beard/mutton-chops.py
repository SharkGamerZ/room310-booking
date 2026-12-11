"""Mutton chops

Two sideburns that start at the ear, widen down the cheek and stop at the jaw corner, so the chin and the mouth
stay clean. Each is a thin skin lying on the head (the shared `lib/ribbon.py` surface), tapering to a point on the
cheek, with the darker `:d1` tone along the lower edge and the slanted hairline. Channel `main` is the colour.
Option `length`: how far the chops reach toward the chin.
"""
from lib.ribbon import columns, ribbon, smooth

META = dict(
    id='mutton-chops', name='Mutton chops', category='beard',
    tags=['beard', 'mutton-chops'], author='room310', licence='CC0-1.0', layer=1,
    options={'length': ['short', 'medium', 'long']},
    channels={'main': dict(label='Beard', default='#3a2a23', family='hair')},
)

# u where the chop ends on the cheek, height at the ear end, how far out of the head
LENGTHS = {'short': (13.0, 19.5, 1.3), 'medium': (10.5, 20.5, 1.6), 'long': (8.0, 21.5, 1.9)}
U_EAR = 31.5


def build(ctx, length='medium'):
    u_in, z_ear, off = LENGTHS[length]

    def lo(u):
        return 0.25

    def hi(u):
        t = (abs(u) - u_in) / (U_EAR - u_in)
        if t <= 0.0:
            return 0.25
        # a rounded tip on the cheek, then a straight slant up to the ear
        return 0.25 + (z_ear - 0.25) * (min(1.0, t) ** 0.85) * smooth(t * 5.0)

    segs = [
        (0.0, -0.5, 0.0, off, 'ch:main', 1),
        (0.0, off, 0.1, off, 'ch:main:d1', 1),
        (0.1, off, 0.88, off, 'ch:main', 1),
        (0.88, off, 1.0, 0.0, 'ch:main', 1),
    ]
    for sign in (1, -1):
        us = columns(ctx, u_in * sign, U_EAR * sign, 2.2)
        ribbon(ctx, 'chop%d' % sign, us, lo, hi, segs, snap=True)
