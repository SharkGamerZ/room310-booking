"""Make a self-contained copy of an HTML report: every <img src="relative"> becomes a WebP data URI.

Usage: python3 -I scripts/room3d/inline-report.py <report.html> <out.html>
"""
import base64, io, pathlib, re, sys
from PIL import Image

src, out = map(pathlib.Path, sys.argv[1:3])
base = src.parent
MAX_W = 1600


def inline(m):
    path = (base / m.group(1)).resolve()
    if not path.is_file():
        return m.group(0)
    im = Image.open(path)
    if im.width > MAX_W:
        im = im.resize((MAX_W, round(im.height * MAX_W / im.width)), Image.LANCZOS)
    buf = io.BytesIO()
    if getattr(im, "is_animated", False):
        im.save(buf, "WEBP", save_all=True, quality=82)
    else:
        im.convert("RGBA" if im.mode in ("RGBA", "LA", "P") else "RGB").save(buf, "WEBP", quality=88)
    return 'src="data:image/webp;base64,' + base64.b64encode(buf.getvalue()).decode() + '"'


html = src.read_text()
html = re.sub(r'src="(?!data:|https?:)([^"]+)"', inline, html)
html = html.replace(' loading="lazy"', "")
out.write_text(html)
print(out, f"{out.stat().st_size / 1e6:.1f} MB")
