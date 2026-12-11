"""Soul patch: a small diamond of hair just under the lower lip, the rest of the chin bare.

One patch on the head (the shared `lib/beardkit.py` surface), pointing down, wider than before so it still reads
at room size. Option `length`: how far it reaches down the chin. Channel `main` is the colour.
"""
from lib.beardkit import patch

META = dict(
    id='soul-patch', name='Soul patch', category='beard',
    tags=['beard', 'soul-patch'], author='room310', licence='CC0-1.0', layer=1,
    options={'length': ['short', 'medium']},
    channels={'main': dict(label='Beard', default='#3a2a23', family='hair')},
)

REACH = {'short': 6.8, 'medium': 4.6}   # height of the point above the chin plane (cm)


def build(ctx, length='short'):
    z_pt = REACH[length]
    half = 3.4

    def lo(u):
        x = min(1.0, abs(u) / half)
        return z_pt + (10.2 - z_pt) * x if x < 1.0 else 10.2

    def hi(u):
        return 10.9 if abs(u) < half else 10.2

    patch(ctx, 'patch', half, lo, hi, off=1.1, fill=lambda u: 0.5, step=1.1)
