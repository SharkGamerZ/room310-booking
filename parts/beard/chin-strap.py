"""Chin strap

A narrow band of hair that follows the jawline from ear to ear along the lower edge of the face, lying on the
head's jaw bevel (the shared `lib/ribbon.py` surface), and rising up the side of the face to the ears. No
moustache and no chin pad: the mouth, the lip and the chin stay bare. Channel `main` is the colour; the lower
edge is its darker `:d1` tone. Option `length` is the band: short is thin, long is a broad strap.
"""
from lib.ribbon import columns, ribbon, smooth

META = dict(
    id='chin-strap', name='Chin strap', category='beard',
    tags=['beard', 'chin-strap'], author='room310', licence='CC0-1.0', layer=1,
    options={'length': ['short', 'medium', 'long']},
    channels={'main': dict(label='Beard', default='#3a2a23', family='hair')},
)

# band width (cm, measured across the band), how far out of the head it lies
LENGTHS = {'short': (5.4, 0.9), 'medium': (7.0, 1.05), 'long': (8.6, 1.2)}

U_FLAT = 22.0   # the band runs along the bottom edge up to here (end of the front corner)
U_END = 31.0    # and ends below the ear (the ear spans u 26 to 32)
RISE = 15.0     # how high the band has climbed at its end


def centre(u):
    au = abs(u)
    if au <= U_FLAT:
        return 0.0
    t = (au - U_FLAT) / (U_END - U_FLAT)
    return RISE * smooth(t) ** 1.3


def build(ctx, length='medium'):
    width, off = LENGTHS[length]

    def lo(u):
        return 0.25 + centre(u)

    def hi(u):
        # keep the measured width of the band on the climb: the taller it slopes, the taller the cut
        au = abs(u)
        d = (centre(au + 0.3) - centre(au - 0.3)) / 0.6
        return lo(u) + width * min(1.9, (1.0 + d * d) ** 0.5)

    segs = [
        (0.0, -0.5, 0.0, off, 'ch:main', 1),
        (0.0, off, 0.12, off, 'ch:main:d1', 1),
        (0.12, off, 0.82, off, 'ch:main', 1),
        (0.82, off, 1.0, 0.0, 'ch:main', 1),
    ]
    ribbon(ctx, 'strap', columns(ctx, U_END, -U_END, 2.2), lo, hi, segs, snap=True)
