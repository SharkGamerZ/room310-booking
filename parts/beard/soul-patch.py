"""Soul patch: a small solid patch under the lower lip with a darker `:d1` under-edge.

Channel `main` is the colour.
"""
META = dict(
    id='soul-patch', name='Soul patch', category='beard',
    tags=['beard', 'soul-patch'], author='room310', licence='CC0-1.0', layer=1,
    options={'length': ['short', 'medium']},
    channels={'main': dict(label='Beard', default='#3a2a23', family='hair')},
)

LENGTHS = {'short': (2.4, 9.8, 11.8), 'medium': (2.8, 9.4, 12.2)}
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


def chin_point(ctx, width, top_z, drop, depth, tip=0.55, front_offset=0.0):
    """A thin tapered chin plate, closed on every side; goes into the `beard-chin` sub-mesh."""
    h0, hd = ctx.h0, ctx.hd
    M = ctx.M_head
    c = ctx.channel('main')
    front = hd / 2 + front_offset
    pts = [(-width, h0 + top_z), (width, h0 + top_z), (width * 0.95, h0 - 1.0),
           (width * tip, h0 - drop * 0.52), (0.0, h0 - drop), (-width * tip, h0 - drop * 0.52),
           (-width * 0.95, h0 - 1.0)]
    chin = ctx.part('head', tag='beard-chin')
    # a thin plate on the chin front; a deep prism would show a big black side face below the jaw
    chin.prism('chin', pts, front - 1.2, front + depth - 0.1, c, M=M)


def connector(ctx, x0, x1, z0, z1):
    """A small vertical strip joining a moustache end to the chin, on the face plane."""
    hd = ctx.hd
    face = ctx.part('head')
    face.box('conn%d' % int(x0 * 10), (x0, hd / 2 - 0.2, ctx.h0 + z0), (x1, hd / 2 + 0.55, ctx.h0 + z1),
             ctx.channel('main'), M=ctx.M_head, rv=0.3, seg=1)


def build(ctx, length='medium'):
    width, low, high = LENGTHS[length]
    hd = ctx.hd
    face = ctx.part('head')
    c = ctx.channel('main')
    edge = ctx.channel('main', 'd1')
    face.box('patch-edge', (-width - 0.15, hd / 2 - 0.1, ctx.h0 + low - 0.2),
             (width + 0.15, hd / 2 + 0.45, ctx.h0 + high + 0.1), edge, M=ctx.M_head)
    face.box('patch', (-width, hd / 2 + 0.1, ctx.h0 + low), (width, hd / 2 + 0.6, ctx.h0 + high),
             c, M=ctx.M_head, rv=0.4, seg=1)
