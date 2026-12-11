"""Read world xyz from a pos=1 render. Usage: python3 -I pick.py pos.png u,v [u,v ...] (render pixels)."""
import sys
from PIL import Image
im = Image.open(sys.argv[1]).convert('RGB')
for a in sys.argv[2:]:
    u, v = map(int, a.split(','))
    vals = []
    for du in (-1, 0, 1):
        for dv in (-1, 0, 1):
            vals.append(im.getpixel((u + du, v + dv)))
    r, g, b = sorted(vals)[4]
    if (r, g, b) == (0, 0, 0):
        print(a, 'background'); continue
    print(a, f"x={r / 255 * 6.5:.2f} y={g / 255 * 3:.2f} z={b / 255 * 6 - 1:.2f}")
