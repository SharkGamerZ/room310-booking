"""Colour helpers (pure Python): hex, linear conversion and the two-step tone derivation.

`derive_tone` equals `deriveTone()` in src/lib/characters/palettes.ts (HSL lightness steps of the
habbo theme). A part glb stores the channel DEFAULT colour in its `ch:` materials so previews look
right; the runtime assembler replaces them by name.
"""

import re

HEX_RE = re.compile(r'^#[0-9a-f]{6}$')

TONE_LIGHTEN = 0.12
TONE_DARKEN = 0.18


def hex_to_rgb(text):
    text = text.lstrip('#')
    return tuple(int(text[i:i + 2], 16) / 255.0 for i in (0, 2, 4))


def rgb_to_hex(rgb):
    return '#' + ''.join('%02x' % int(round(min(1.0, max(0.0, v)) * 255)) for v in rgb)


def rgb_to_hsl(r, g, b):
    mx, mn = max(r, g, b), min(r, g, b)
    lightness = (mx + mn) / 2
    if mx == mn:
        return 0.0, 0.0, lightness
    delta = mx - mn
    saturation = delta / (2 - mx - mn) if lightness > 0.5 else delta / (mx + mn)
    if mx == r:
        hue = (g - b) / delta + (6 if g < b else 0)
    elif mx == g:
        hue = (b - r) / delta + 2
    else:
        hue = (r - g) / delta + 4
    return hue / 6, saturation, lightness


def _hue_to_rgb(p, q, t):
    if t < 0:
        t += 1
    if t > 1:
        t -= 1
    if t < 1 / 6:
        return p + (q - p) * 6 * t
    if t < 1 / 2:
        return q
    if t < 2 / 3:
        return p + (q - p) * (2 / 3 - t) * 6
    return p


def hsl_to_rgb(h, s, l):
    if s == 0:
        return l, l, l
    q = l * (1 + s) if l < 0.5 else l + s - l * s
    p = 2 * l - q
    return _hue_to_rgb(p, q, h + 1 / 3), _hue_to_rgb(p, q, h), _hue_to_rgb(p, q, h - 1 / 3)


def derive_tone(hex_colour, tone):
    """One dark (`d1`) or light (`l1`) step of a colour."""
    h, s, l = rgb_to_hsl(*hex_to_rgb(hex_colour))
    l = min(1.0, l + TONE_LIGHTEN) if tone == 'l1' else max(0.0, l - TONE_DARKEN)
    return rgb_to_hex(hsl_to_rgb(h, s, l))


def srgb_to_linear(value):
    if value <= 0.04045:
        return value / 12.92
    return ((value + 0.055) / 1.055) ** 2.4


def hex_to_linear(text):
    return tuple(srgb_to_linear(v) for v in hex_to_rgb(text))
