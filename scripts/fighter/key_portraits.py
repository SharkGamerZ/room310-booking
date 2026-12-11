"""Turns raw fighter frames (magenta backdrop) into transparent pictures.

usage: python3 -I scripts/fighter/key_portraits.py <raw dir> <out dir> <key>...

Pixel art has no antialiasing, so the backdrop is the exact colour #ff00ff; a small
tolerance covers screenshot colour rounding. The result is trimmed to a 56-colour
palette (flat toon colours, so nothing visible changes) to keep each picture small.
"""
import sys
from pathlib import Path

from PIL import Image

KEY = (255, 0, 255)
TOLERANCE = 18


def main() -> int:
    raw, out, keys = Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3:]
    out.mkdir(parents=True, exist_ok=True)
    for key in keys:
        image = Image.open(raw / f"{key}.png").convert("RGBA")
        pixels = image.load()
        width, height = image.size
        clear = 0
        for y in range(height):
            for x in range(width):
                r, g, b, _ = pixels[x, y]
                if abs(r - KEY[0]) <= TOLERANCE and g <= TOLERANCE and abs(b - KEY[2]) <= TOLERANCE:
                    pixels[x, y] = (0, 0, 0, 0)
                    clear += 1
        if clear < width * height * 0.3:
            print(f"{key}: only {clear} backdrop pixels, is the figure framed?", file=sys.stderr)
            return 1
        rgb = image.convert("RGB")
        alpha = image.getchannel("A")
        paletted = rgb.quantize(colors=56, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).convert("RGBA")
        paletted.putalpha(alpha)
        paletted.save(out / f"{key}.png", optimize=True)
        print(f"{key}: {(out / f'{key}.png').stat().st_size} bytes")
    return 0


if __name__ == "__main__":
    sys.exit(main())
