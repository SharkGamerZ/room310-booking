"""Side-by-side photo | render with a shared grid in photo px. Usage: python3 -I pair.py pid src out.png [step] [x0,y0,x1,y1]"""
import sys, os
from PIL import Image, ImageDraw, ImageFont
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from p2 import photo_path, OUT, SIZES
pid, src, out = sys.argv[1:4]
step = int(sys.argv[4]) if len(sys.argv) > 4 else 100
w, h = SIZES[pid]
box = tuple(map(int, sys.argv[5].split(','))) if len(sys.argv) > 5 else (0, 0, w, h)
ph = Image.open(photo_path(pid)).convert('RGB')
r = Image.open(os.path.join(OUT, f'render-{pid}-{src}.png')).convert('RGB').resize((w, h), Image.BILINEAR)
font = ImageFont.truetype('/usr/share/fonts/TTF/DejaVuSans-Bold.ttf', 13)
tiles = []
for im in (ph, r):
    c = im.crop(box); s = min(1000 / c.width, 1100 / c.height)
    c = c.resize((round(c.width * s), round(c.height * s)), Image.LANCZOS); d = ImageDraw.Draw(c)
    gx = (box[0] // step + 1) * step
    while gx < box[2]:
        X = (gx - box[0]) * s; d.line([(X, 0), (X, c.height)], fill=(255, 0, 255)); d.text((X + 2, 2), str(gx), fill=(255, 255, 0), font=font, stroke_width=2, stroke_fill=(0, 0, 0)); gx += step
    gy = (box[1] // step + 1) * step
    while gy < box[3]:
        Y = (gy - box[1]) * s; d.line([(0, Y), (c.width, Y)], fill=(255, 0, 255)); d.text((2, Y + 2), str(gy), fill=(255, 255, 0), font=font, stroke_width=2, stroke_fill=(0, 0, 0)); gy += step
    tiles.append(c)
o = Image.new('RGB', (tiles[0].width * 2 + 10, tiles[0].height), 'white')
o.paste(tiles[0], (0, 0)); o.paste(tiles[1], (tiles[0].width + 10, 0)); o.save(out)
