"""Close-up contact sheets: python3 -I scripts/characters/hair-audit-closeups.py <audit-dir> <category> [scale]

Four close-ups (room directions 45/135/225/315) per part, default colours, 8 parts per file:
<audit-dir>/closeups-<category>-<n>.png. Used to judge shapes, holes and clipping at a glance.
"""
import json
import pathlib
import sys

from PIL import Image, ImageDraw, ImageFont

root = pathlib.Path(sys.argv[1])
category = sys.argv[2]
scale = float(sys.argv[3]) if len(sys.argv) > 3 else 0.6
manifest = json.loads((root / 'manifest.json').read_text())
names = sorted(p for p, e in manifest.items() if e['category'] == category)
font = ImageFont.load_default(size=13)
w, h = int(300 * scale), int(330 * scale)
for n, i in enumerate(range(0, len(names), 6), 1):
    group = names[i:i + 6]
    sheet = Image.new('RGB', (110 + 4 * (w + 4), len(group) * (h + 4) + 4), (247, 244, 236))
    d = ImageDraw.Draw(sheet)
    for r, part in enumerate(group):
        d.text((6, r * (h + 4) + 10), part, fill=(30, 30, 30), font=font)
        for c, az in enumerate((45, 135, 225, 315)):
            f = root / 'panels' / part / f'main.close-{az}.png'
            im = Image.open(f).convert('RGB').resize((w, h), Image.LANCZOS)
            sheet.paste(im, (110 + c * (w + 4), r * (h + 4) + 4))
    sheet.save(root / f'closeups-{category}-{n}.png')
