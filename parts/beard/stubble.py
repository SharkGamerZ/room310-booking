"""Stubble: a light, even five-o'clock shadow over the cheeks, the jaw, the chin and the upper lip.

Two layers on the head (the shared `lib/ribbon.py` surface). The base is a very thin skin with a window for the
mouth, in the veil tone of the beard colour over the wearer's skin (channel `shade`, family skin, tone `v1`: the
beard colour mixed 40 % into the skin), so the shadow follows the chosen colour (grey under a grey beard, warm
brown under a brown one) and is always lighter than the beard itself: a shadow of the skin, not hair. On it, a
fine regular stipple of beard colour (channel `main`, one light step), one art pixel a dot at about one cell in
eight, makes it hair. Channel `main` is the beard colour.
"""
from lib.ribbon import columns, dots, ribbon, smooth

META = dict(
    id='stubble', name='Stubble', category='beard',
    tags=['beard', 'moustache', 'stubble'], author='room310', licence='CC0-1.0', layer=1,
    options={'length': ['short']},
    channels={'main': dict(label='Beard', default='#3a2a23', family='hair'),
              'shade': dict(label='Shadow', default='#e8b592', family='skin')},
)

OFF = 0.25
DOT_OFF = 0.5
U_END = 30.0
PITCH = 2.5       # between rows (cm) and, within a row, between neighbours is twice that, shifted every row


def cheek(u):
    """Top of the shadow: only the chin under the mouth, rising to the cheek bone beside it."""
    au = abs(u)
    if au < 5.6:
        return 10.1
    if au < 10.0:
        return 10.1 + 8.4 * smooth((au - 5.6) / 4.4)
    # the cheek line falls toward the ear: a jaw-shaped shadow, not a rectangle
    return 18.5 - 9.0 * smooth((au - 10.0) / (U_END - 10.0))


def stipple():
    """(u, z) of the dots: a staggered grid, kept off the mouth window and the eyes."""
    cells = []
    row = 0
    z = 1.2
    while z < 19.0:
        shift = PITCH if row % 2 else 0.0
        u = 1.1 + shift
        while u < U_END - 1.0:
            for sign in (1, -1):
                uu = u * sign
                if z <= cheek(uu) - 0.6 or (14.9 < z < 15.8 and abs(uu) < 7.5):
                    cells.append((uu, z))
            u += 2 * PITCH
        z += PITCH
        row += 1
    return cells


def build(ctx, length='short'):
    shade = 'ch:shade:v1'
    segs = [(0.0, 0.0, 0.0, OFF, shade, 1), (0.0, OFF, 0.85, OFF, shade, 1), (0.85, OFF, 1.0, 0.0, shade, 1)]
    ribbon(ctx, 'jaw', columns(ctx, U_END, -U_END, 3.4), lambda u: 0.25, cheek, segs, snap=True)
    # the upper lip, between the mouth and the nose
    ribbon(ctx, 'lip', columns(ctx, 8.2, -8.2, 4.2), lambda u: 14.5, lambda u: 16.1, segs)
    dots(ctx, 'hairs', stipple(), 1.1, DOT_OFF, 'ch:main:l1')
