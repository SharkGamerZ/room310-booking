"""Legacy per-person atlas constants and the pixel canvas (128 x 128).

Extracted unchanged from scripts/room3d/habbo/export.py (task T2). The new
character atlas (128 x 384) lives in atlas-layout.json and the runtime painter
src/lib/characters/paint.ts; this module serves the legacy export until the
migration retires it. Standard library only.
"""

import math
import struct
import zlib

# ---------------------------------------------------------------- pixel texture
# Every person gets one 128 x 128 base-colour atlas: a painted face decal for
# all of them, plus Matteo's jacket print. The atlas is PNG at 8 bits per
# channel, nearest filtered, embedded in the glb. Cells are (x0, y0, x1, y1)
# texels with the origin in the bottom-left corner, matching glTF UVs.
TEX_SIZE = 128
TEX_CELLS = {
    'face': (0, 0, 32, 64),
    'sleeve': (32, 0, 64, 64),
    'side': (64, 0, 96, 64),
    'shoulder': (96, 0, 128, 64),
    'torso-front': (0, 64, 64, 128),
    'torso-back': (64, 64, 128, 128),
}
# Where the elbow falls on the 'sleeve' cell of a bare, inked arm: V runs from
# the wrist (0) to the sleeve hem (1). A standing short-sleeved arm of the
# default proportions puts its elbow there too, so one painted cell serves the
# hanging arm and the seated one (forearm 0..ELBOW_V, upper arm ELBOW_V..1).
ELBOW_V = 0.62
TEX_IMAGES = {}

# Matteo's track jacket: white chest and shoulders over a grey-teal lower
# body, the boundary a chevron that rises from the belly to the armpits. The
# chevron sits low enough that the white survives the room camera and the
# pixel pass's shading; at the old height the visible 3/4 chest was all teal.
JACKET_WHITE = 0.30
JACKET_SIDE = 0.55

# Andrea's chest print: the sub-rectangle of the torso-front cell that his
# printed decal samples. The hoodie boxes stay flat-coloured, so only this
# window is painted; flip_u keeps the script reading left to right.
ANDREA_PRINT_SUB = (0.10, 0.10, 0.92, 0.36)


def tex_rgb(text):
    text = text.lstrip('#')
    return tuple(int(text[i:i + 2], 16) for i in (0, 2, 4))


class TexCanvas:
    """A tiny RGB pixel canvas; every fill is hard-edged, no filtering."""

    def __init__(self, size=TEX_SIZE):
        self.size = size
        self.px = bytearray(b'\xff' * (size * size * 4))

    def set(self, x, y, colour):
        if 0 <= x < self.size and 0 <= y < self.size:
            i = (y * self.size + x) * 4
            self.px[i] = colour[0]
            self.px[i + 1] = colour[1]
            self.px[i + 2] = colour[2]
            self.px[i + 3] = 255

    def rect(self, x0, y0, x1, y1, colour):
        for y in range(max(0, int(y0)), min(self.size, int(y1))):
            for x in range(max(0, int(x0)), min(self.size, int(x1))):
                self.set(x, y, colour)

    def cell_rect(self, cell, x0, y0, x1, y1, colour):
        self.rect(cell[0] + x0, cell[1] + y0, cell[0] + x1, cell[1] + y1, colour)

    def cell_poly(self, cell, pts, colour):
        self.poly([(cell[0] + x, cell[1] + y) for x, y in pts], colour)

    def poly(self, pts, colour):
        ys = [p[1] for p in pts]
        for y in range(int(math.floor(min(ys))), int(math.ceil(max(ys)))):
            yc = y + 0.5
            spans = []
            for i in range(len(pts)):
                ax, ay = pts[i]
                bx, by = pts[(i + 1) % len(pts)]
                if (ay <= yc < by) or (by <= yc < ay):
                    t = (yc - ay) / (by - ay)
                    spans.append(ax + t * (bx - ax))
            spans.sort()
            for i in range(0, len(spans) - 1, 2):
                self.rect(int(round(spans[i])), y, int(round(spans[i + 1])), y + 1, colour)

    def png(self):
        def chunk(tag, data):
            return (struct.pack('>I', len(data)) + tag + data +
                    struct.pack('>I', zlib.crc32(tag + data) & 0xffffffff))

        raw = bytearray()
        stride = self.size * 4
        for y in range(self.size - 1, -1, -1):
            raw.append(0)
            raw.extend(self.px[y * stride:(y + 1) * stride])
        return (b'\x89PNG\r\n\x1a\n' +
                chunk(b'IHDR', struct.pack('>IIBBBBB', self.size, self.size, 8, 6, 0, 0, 0)) +
                chunk(b'IDAT', zlib.compress(bytes(raw), 9)) +
                chunk(b'IEND', b''))

    def save(self, path):
        with open(path, 'wb') as handle:
            handle.write(self.png())
