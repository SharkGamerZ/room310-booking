"""Goatee: a moustache and a rounded chin patch joined by a strip down each corner of the mouth, narrow at the chin.

Three patches on the head (the shared `lib/beardkit.py` surface). The chin patch is a narrow shield that reaches
down below the jaw line by `length`. It is tagged `beard-chin` for the part below the jaw, so a scarf hides it.
Channel `main` is the colour. It takes the moustache slot too (it carries its own).
"""
from lib.beardkit import ellipse_lo_hi, patch
from lib.ribbon import smooth

META = dict(
    id='goatee', name='Goatee', category='beard',
    tags=['beard', 'goatee', 'moustache'], author='room310', licence='CC0-1.0', layer=1, occupies=['moustache'],
    options={'length': ['short', 'medium', 'long']},
    channels={'main': dict(label='Beard', default='#3a2a23', family='hair')},
)

DROP = {'short': 1.0, 'medium': 3.2, 'long': 5.6}


def build(ctx, length='medium'):
    drop = DROP[length]
    # chin shield: wide under the lip, narrowing to a rounded point under the chin
    def lo(u):
        x = min(1.0, abs(u) / 5.6)
        return 0.25 - drop * (1.0 - x ** 1.8) ** 0.8 if x < 1.0 else 0.25

    def hi(u):
        x = min(1.0, abs(u) / 5.6)
        return 11.0 - 1.6 * x ** 2 if x < 1.0 else 0.25

    patch(ctx, 'chin', 5.6, lo, hi, off=1.0, fill=lambda u: 0.55)
    patch(ctx, 'stache', 9.6, lambda u: 15.4, lambda u: 19.2 - 3.8 * smooth((abs(u) - 4.0) / 5.6), off=1.0,
          fill=lambda u: 0.0)
    for sign in (1, -1):
        patch(ctx, 'strip%d' % sign, 7.4, lambda u: 9.8,
              lambda u: 16.0 if 5.2 <= abs(u) <= 7.4 and (u > 0) == (sign > 0) else 9.8, off=1.0, fill=lambda u: 0.0,
              step=1.0)
