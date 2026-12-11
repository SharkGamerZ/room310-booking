"""The character atlas layout (128 x 384), Python side of docs/characters/FORMAT.md section 4.

Cells are [x0, y0, x1, y1] texels with the origin at the bottom-left, as in glTF UV space (v up) and
the legacy TEX_CELLS. `gen_reference.py` writes the same table to atlas-layout.json; a vitest test
pins it to ATLAS_LAYOUT in src/lib/characters/atlas.ts. Pure standard library.
"""

WIDTH = 128
HEIGHT = 384

_BAND_1 = {
    'face': [0, 0, 32, 64],
    'sleeve': [32, 0, 64, 64],
    'side': [64, 0, 96, 64],
    'shoulder': [96, 0, 128, 64],
    'torso-front': [0, 64, 64, 128],
    'torso-back': [64, 64, 128, 128],
}


def _shift(band, offset):
    return {name: [x0, y0 + offset, x1, y1 + offset] for name, (x0, y0, x1, y1) in band.items()}


LAYOUT = {
    'width': WIDTH,
    'height': HEIGHT,
    'top': _shift(_BAND_1, 0),
    'outer': _shift(_BAND_1, 128),
    'extras': {
        'bottom-front': [0, 256, 32, 320],
        'bottom-back': [32, 256, 64, 320],
        'tattoo-l': [64, 256, 96, 320],
        'tattoo-r': [96, 256, 128, 320],
        'chest-print': [0, 320, 64, 384],
        'spare': [64, 320, 128, 384],
    },
}


def cells():
    """Cell table for Part.uv_box, uv_along and decal: top cells by plain name (the legacy names),
    the others as `outer.<name>` and `extras.<name>`."""
    out = {}
    for name, cell in LAYOUT['top'].items():
        out[name] = tuple(cell)
    for band in ('outer', 'extras'):
        for name, cell in LAYOUT[band].items():
            out['%s.%s' % (band, name)] = tuple(cell)
    return out
