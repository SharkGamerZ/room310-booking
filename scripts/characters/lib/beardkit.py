"""Small shared pieces for the rebuilt beards (beard-trim, circle, goatee, soul-patch): rounded patches that hug
the head, made with the ribbon surface of `ribbon.py`. Runs inside Blender.

A patch is a ribbon over |u| <= `half` (cm along the head outline from the middle of the face) whose bottom `lo(u)`
and top `hi(u)` shape it: where the two meet it has no height, so a rounded or pointed outline is just two curves.
Edges are chamfered back into the head so the pixel pass draws no step line.
"""
from lib.ribbon import columns, ribbon, smooth


def patch(ctx, name, half, lo, hi, off=0.9, fill=None, tag=None, step=1.6, edge=True):
    main, dark = 'ch:main', 'ch:main:d1'
    segs = [(0.0, -0.5, 0.0, off, main, 1)]
    if edge:
        segs.append((0.0, off, 0.1, off, dark, 1))
        segs.append((0.1, off, 0.9, off, main, 1))
    else:
        segs.append((0.0, off, 0.9, off, main, 1))
    segs.append((0.9, off, 1.0, 0.0, main, 1))
    ribbon(ctx, name, columns(ctx, half, -half, step), lo, hi, segs, fill=fill, tag=tag, snap=True)


def ellipse_lo_hi(z_mid, z_half, half, power=2.0, floor=0.25):
    """`lo`, `hi` of an ellipse-like patch centred at height `z_mid`, `z_half` tall each way, `half` wide."""
    def span(u):
        x = min(1.0, abs(u) / half)
        return z_half * (1.0 - x ** power) ** (1.0 / power)

    return (lambda u: max(floor, z_mid - span(u))), (lambda u: max(floor, z_mid + span(u)))
