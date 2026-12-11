"""Crop a photo region and overlay a labelled pixel grid, for reading coordinates by eye.
Usage: python3 -I grid.py in.jpg out.png x0,y0,x1,y1 [step] [maxside]
Grid labels are in the coordinates of in.jpg (not of the scaled crop)."""
import sys
from PIL import Image, ImageDraw, ImageFont

def main():
    src, out, box = sys.argv[1:4]
    step = int(sys.argv[4]) if len(sys.argv) > 4 else 100
    maxside = int(sys.argv[5]) if len(sys.argv) > 5 else 1400
    im = Image.open(src).convert('RGB')
    x0, y0, x1, y1 = map(int, box.split(','))
    x0, y0 = max(x0, 0), max(y0, 0); x1, y1 = min(x1, im.width), min(y1, im.height)
    c = im.crop((x0, y0, x1, y1))
    s = min(maxside / c.width, maxside / c.height)
    c = c.resize((round(c.width * s), round(c.height * s)), Image.LANCZOS)
    d = ImageDraw.Draw(c)
    try:
        font = ImageFont.truetype('/usr/share/fonts/TTF/DejaVuSans-Bold.ttf', 14)
    except OSError:
        font = ImageFont.load_default()
    gx = (x0 // step + 1) * step
    while gx < x1:
        X = (gx - x0) * s
        major = gx % (step * 5) == 0
        d.line([(X, 0), (X, c.height)], fill=(0, 255, 255) if major else (255, 0, 255), width=1)
        d.text((X + 2, 2), str(gx), fill=(255, 255, 0), font=font, stroke_width=2, stroke_fill=(0, 0, 0))
        gx += step
    gy = (y0 // step + 1) * step
    while gy < y1:
        Y = (gy - y0) * s
        major = gy % (step * 5) == 0
        d.line([(0, Y), (c.width, Y)], fill=(0, 255, 255) if major else (255, 0, 255), width=1)
        d.text((2, Y + 2), str(gy), fill=(255, 255, 0), font=font, stroke_width=2, stroke_fill=(0, 0, 0))
        gy += step
    c.save(out)

if __name__ == '__main__':
    main()
