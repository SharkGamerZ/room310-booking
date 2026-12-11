"""Full long beard

A full beard that follows the jaw from sideburn to sideburn and hangs a few cm under the chin with a rounded, slightly
pointed bottom. It covers the jaw and the cheeks, leaves a window for the mouth and includes the moustache (it
occupies the moustache slot). The jaw part is a thin skin on the head (the shared `lib/ribbon.py` surface) that
swells out of the jaw bevel toward the front; the part below the chin is its own sub-mesh, tagged `beard-chin`
(a scarf hides it). Channel `main` is the colour, the lower edge and the hairline are its darker `:d1` tone.
Option `length`: how far it hangs under the chin.
"""
from lib.ribbon import columns, ribbon, smooth

META = dict(
    id='long-full', name='Full long beard', category='beard',
    tags=['beard', 'full', 'moustache'], author='room310', licence='CC0-1.0', layer=1, occupies=['moustache'],
    options={'length': ['short', 'medium', 'long']},
    channels={'main': dict(label='Beard', default='#3a2a23', family='hair')},
)

LENGTHS = {'short': 2.6, 'medium': 5.0, 'long': 8.0}   # hang below the chin (cm)
OFF = 0.8
U_END = 31.0
HANG_W = 14.0    # half width of the piece under the chin


def fill(u):
    au = abs(u)
    return 0.12 + 0.43 * (1.0 - smooth((au - 4.0) / 16.0))


def top(u):
    """The hairline: a U round the mouth, rising along the cheek to the sideburn at the ear."""
    au = abs(u)
    if au < 5.6:
        return 10.4
    if au < 9.6:
        return 10.4 + 5.2 * smooth((au - 5.6) / 4.0)     # up to the moustache wing
    return 15.6 + 4.0 * smooth((au - 9.6) / 18.0)


def moustache(ctx, depth, pad=4.0, wing=9.6, pad_top=19.3, pad_bottom=15.7,
              wing_top=18.5, wing_bottom=15.3):
    """A centre pad and two wings in front of the shell, with a dark lower edge."""
    hw, hd = ctx.hw, ctx.hd
    M = ctx.M_head
    face = ctx.part('head')
    c = ctx.channel('main')
    edge = ctx.channel('main', 'd1')
    front = hd / 2
    y0, y1 = front - 0.2, front + depth + 0.45
    face.box('stache-pad', (-pad, y0, ctx.h0 + pad_bottom), (pad, y1, ctx.h0 + pad_top),
             c, M=M, rv=0.8, seg=1)
    for sx in (-1, 1):
        xa, xb = sorted((sx * (pad - 0.6), sx * wing))
        face.box('stache-wing%d' % sx, (xa, y0, ctx.h0 + wing_bottom),
                 (xb, y1 - 0.15, ctx.h0 + wing_top), c, M=M, rv=0.7, seg=1)
        face.box('stache-edge%d' % sx, (xa, y0 - 0.1, ctx.h0 + wing_bottom - 0.3),
                 (xb, y1 - 0.35, ctx.h0 + wing_bottom + 0.15), edge, M=M)


def build(ctx, length='medium'):
    drop = LENGTHS[length]
    main, edge = 'ch:main', 'ch:main:d1'
    jaw_segs = [(0.0, -0.5, 0.0, OFF, main, 1), (0.0, OFF, 0.9, OFF, main, 1), (0.9, OFF, 1.0, 0.0, main, 1)]
    ribbon(ctx, 'jaw', columns(ctx, U_END, -U_END, 3.2), lambda u: 0.25, top, jaw_segs, fill=fill, snap=True)

    def hang_lo(u):
        x = min(1.0, abs(u) / HANG_W)
        # rounded, a little pointed: a bowl whose middle is the lowest point
        return 0.25 - (drop + 0.25) * (1.0 - x ** 1.7) ** 0.85

    hang_segs = [(0.0, -2.5, 0.0, OFF, main, 1), (0.0, OFF, 0.12, OFF, edge, 1), (0.12, OFF, 1.0, OFF, main, 1)]
    ribbon(ctx, 'hang', columns(ctx, HANG_W, -HANG_W, 3.2), hang_lo, lambda u: 0.25, hang_segs, fill=fill, tag='beard-chin')
    moustache(ctx, 1.2)
