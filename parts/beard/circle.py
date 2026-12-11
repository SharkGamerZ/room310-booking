"""Circle beard: a ring of hair round the mouth, a moustache joined to a chin patch by a strip down each side.

Four patches on the head (the shared `lib/beardkit.py` surface): a moustache over the lip, a rounded chin patch,
and two thin strips that join them at the corners of the mouth, so the mouth itself stays bare in the middle of a
clean, closed outline. Channel `main` is the colour, the lower edges its darker `:d1` tone. It takes the moustache
slot too (it carries its own).
"""
from lib.beardkit import ellipse_lo_hi, patch
from lib.ribbon import smooth

META = dict(
    id='circle', name='Circle beard', category='beard',
    tags=['beard', 'circle', 'moustache'], author='room310', licence='CC0-1.0', layer=1, occupies=['moustache'],
    options={'length': ['short', 'medium', 'long']},
    channels={'main': dict(label='Beard', default='#3a2a23', family='hair')},
)

CHIN = {'short': 3.2, 'medium': 4.6, 'long': 6.0}   # how much taller than the bare chin the patch reaches (cm)


def build(ctx, length='medium'):
    chin_lo, chin_hi = ellipse_lo_hi(5.2, 5.0, 8.2, power=2.6)
    # chin patch: its bottom hangs a little below the jaw line with the length
    drop = CHIN[length] - 3.2   # 0, 1.4 or 2.8 cm: the longer, the lower the patch hangs below the middle
    patch(ctx, 'chin', 8.2, lambda u: max(0.25, chin_lo(u) - 1.0 - drop * 0.35), lambda u: min(10.6, chin_hi(u) + 1.0),
          off=1.0, fill=lambda u: 0.45)
    # moustache over the lip: tapering to the mouth corners
    patch(ctx, 'stache', 9.8, lambda u: 15.2,
          lambda u: 19.2 - 4.2 * smooth((abs(u) - 4.0) / 5.8), off=1.0, fill=lambda u: 0.0)
    # the two strips down the corners of the mouth
    for sign in (1, -1):
        patch(ctx, 'strip%d' % sign, 8.0, lambda u: 9.6,
              lambda u: 16.0 if 5.6 <= abs(u) <= 8.0 and (u > 0) == (sign > 0) else 9.6, off=1.0, fill=lambda u: 0.0,
              step=1.0)
