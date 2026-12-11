#!/usr/bin/env python3
"""Build the photo-vs-render side-by-side page for the photoreal mockup.

  python3 -I scripts/room3d/photoreal/compare.py design-shots/overnight/D

Reads render-*.png from the folder, resizes the matching real photos from
scan/office/2026-12-09/ into <folder>/photos/, and writes <folder>/compare.html
(self-contained apart from the image files next to it). Needs Pillow.
"""
import os
import sys

from PIL import Image

PHOTOS = 'scan/office/2026-12-09'
PAIRS = [
    ('photo-3', 'photo-3.png', 'Passage, printer, tree and plumjuice, looking west-north-west (photo 3)'),
    ('photo-4', 'photo-4.png', 'Passage from the north-east, looking west-south-west (photo 4)'),
    ('photo-07', 'photo-07.jpg', 'Coat rack and desk A/B, looking west from the door (photo 07)'),
]


def main():
    out = sys.argv[1] if len(sys.argv) > 1 else 'design-shots/overnight/D'
    os.makedirs(os.path.join(out, 'photos'), exist_ok=True)
    rows = []
    for key, fname, title in PAIRS:
        render = os.path.join(out, f'render-{key}.png')
        if not os.path.exists(render):
            continue
        im = Image.open(os.path.join(PHOTOS, fname)).convert('RGB')
        im.thumbnail((1600, 1200))
        im.save(os.path.join(out, 'photos', f'{key}.jpg'), quality=88)
        rows.append(f'''<section><h2>{title}</h2>
<div class="pair"><figure><img src="photos/{key}.jpg" alt="photo"><figcaption>Real photo</figcaption></figure>
<figure><img src="render-{key}.png" alt="render"><figcaption>Cycles render (same camera pose)</figcaption></figure></div></section>''')
    extra = []
    for key, title in (('hero', 'Isometric hero view (the app camera: 45 deg azimuth, 30 deg elevation, back walls n and w)'),
                       ('door-north', 'From the door recess looking north (window wall, ceiling grid and LED panels)')):
        if os.path.exists(os.path.join(out, f'render-{key}.png')):
            extra.append(f'<section><h2>{title}</h2><img class="solo" src="render-{key}.png" alt="{key}"></section>')
    html = f'''<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Room 310 photoreal mockup</title>
<style>
:root {{ color-scheme: light dark; --bg:#f4f1ec; --fg:#201c18; --mut:#6b645c; }}
@media (prefers-color-scheme: dark) {{ :root {{ --bg:#17151a; --fg:#ece7df; --mut:#9a948b; }} }}
body {{ margin:0; padding:24px 16px 64px; background:var(--bg); color:var(--fg); font:16px/1.5 system-ui,sans-serif; }}
main {{ max-width:1400px; margin:0 auto; }}
h1 {{ font-size:24px; margin:0 0 4px; }} h2 {{ font-size:16px; margin:28px 0 8px; }}
p.lead {{ color:var(--mut); margin:0 0 8px; max-width:70ch; }}
.pair {{ display:grid; grid-template-columns:1fr 1fr; gap:12px; }}
@media (max-width:800px) {{ .pair {{ grid-template-columns:1fr; }} }}
figure {{ margin:0; }} img {{ width:100%; height:auto; border-radius:6px; display:block; }}
figcaption {{ color:var(--mut); font-size:13px; margin-top:4px; }}
img.solo {{ max-width:1100px; }}
</style></head><body><main>
<h1>Room 310, photoreal mockup</h1>
<p class="lead">Blender Cycles renders of the habbo room geometry with procedural PBR materials, daylight through the window and emissive ceiling LED panels. Camera poses are the ones solved from the owner's photos. Seats are empty; geometry is the stylised app model, not a remodel.</p>
{''.join(rows)}
{''.join(extra)}
</main></body></html>
'''
    path = os.path.join(out, 'compare.html')
    open(path, 'w').write(html)
    print('wrote', path)


if __name__ == '__main__':
    main()
