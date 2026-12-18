"""Post-processing for full.py renders (system python with Pillow).

  python3 post.py bg RAW.png OUT.png [W H]       soft tinted gradient behind a transparent render
  python3 post.py people FRONT.png BACK.png OUT.png
  python3 post.py compare FRONT.png OUT.png
"""
import sys, json
from PIL import Image, ImageDraw, ImageFont, ImageFilter

TOP, BOT = (255, 244, 230), (214, 224, 255)      # warm cream to soft periwinkle
FONT = '/usr/share/fonts/noto/NotoSans-Bold.ttf'
FONT_R = '/usr/share/fonts/noto/NotoSans-Regular.ttf'


def gradient(w, h, top=TOP, bot=BOT):
    g = Image.new('RGBA', (1, h))
    for y in range(h):
        t = y / max(h - 1, 1)
        g.putpixel((0, y), tuple(int(top[i] * (1 - t) + bot[i] * t) for i in range(3)) + (255,))
    g = g.resize((w, h))
    # soft radial glow in the middle
    glow = Image.new('L', (w, h), 0)
    d = ImageDraw.Draw(glow)
    d.ellipse((w * 0.15, h * 0.1, w * 0.85, h * 0.9), fill=110)
    glow = glow.filter(ImageFilter.GaussianBlur(min(w, h) * 0.18))
    white = Image.new('RGBA', (w, h), (255, 255, 255, 255))
    g = Image.composite(white, g, glow.point(lambda v: v // 2))
    return g


def bg(raw, out, size=None):
    im = Image.open(raw).convert('RGBA')
    g = gradient(*im.size)
    g.alpha_composite(im)
    if size:
        g = g.resize(size, Image.LANCZOS)
    g.convert('RGB').save(out)


def people(front, back, out):
    rows = []
    for p in (front, back):
        im = Image.open(p).convert('RGBA')
        meta = json.load(open(p + '.json'))
        rows.append((im, meta))
    W, H = rows[0][0].size
    label_h = -60
    title_h = 90
    total = Image.new('RGBA', (W, title_h + 2 * (H + label_h) + 40))
    total.paste(gradient(*total.size), (0, 0))
    d = ImageDraw.Draw(total)
    f = ImageFont.truetype(FONT, 34)
    ft = ImageFont.truetype(FONT, 44)
    fs = ImageFont.truetype(FONT_R, 26)
    d.text((40, 22), 'Room 310: the people', font=ft, fill=(40, 36, 60))
    d.text((W - 40, 34), 'top: three-quarter front    bottom: back    heights to scale', font=fs, fill=(90, 86, 110), anchor='ra')
    for k, (im, meta) in enumerate(rows):
        y0 = title_h + k * (H + label_h)
        total.alpha_composite(im, (0, y0))
        for n, pm in meta['people'].items():
            x = pm['pts'][0][0]
            d.text((x, y0 + pm['pts'][0][1] + 30), pm['label'], font=f, fill=(40, 36, 60), anchor='ma')
    total.convert('RGB').save(out)


PHOTOS = {   # name: (photo, crop box) in the original photos
    'matteo': ('scan/people/group-7.png', (110, 190, 480, 820)),
    'chiara': ('scan/people/group-7.png', (400, 350, 650, 860)),
    'elia': ('scan/people/group-7.png', (590, 220, 840, 820)),
    'francesco': ('scan/people/group-7.png', (790, 130, 1080, 760)),
    'vladimiro': ('scan/people/group-7.png', (1020, 210, 1300, 820)),
    'marco': ('scan/people/group-7.png', (1250, 220, 1570, 860)),
    'andrea': ('scan/people/group-7.png', (1490, 220, 1830, 860)),
    'desensi': ('scan/people/sc25-3.png', (245, 180, 395, 430)),
    'lorenzo': ('scan/people/sc25-3.png', (375, 225, 515, 480)),
    'saverio': ('scan/people/sc25-3.png', (490, 230, 625, 485)),
}
ORDER = ['lorenzo', 'matteo', 'chiara', 'francesco', 'vladimiro', 'elia', 'marco', 'andrea', 'taha', 'desensi', 'saverio']


def compare(front, out):
    im = Image.open(front).convert('RGBA')
    meta = json.load(open(front + '.json'))
    cw, ch = 300, 400          # each half of a cell
    cols, rows = 4, 3
    pad, lab = 24, 56
    W = cols * (2 * cw + pad) + pad
    H = 90 + rows * (ch + lab + pad) + pad
    total = gradient(W, H)
    d = ImageDraw.Draw(total)
    f = ImageFont.truetype(FONT, 30)
    ft = ImageFont.truetype(FONT, 42)
    d.text((pad, 24), 'Photo vs avatar', font=ft, fill=(40, 36, 60))
    for i, n in enumerate(ORDER):
        cx, cy = pad + (i % cols) * (2 * cw + pad), 90 + (i // cols) * (ch + lab + pad)
        card = Image.new('RGBA', (2 * cw, ch), (255, 255, 255, 235))
        total.alpha_composite(card, (cx, cy))
        if n in PHOTOS:
            p, box = PHOTOS[n]
            ph = Image.open(p).convert('RGBA').crop(box)
            k = min((cw - 12) / ph.width, (ch - 12) / ph.height)
            ph = ph.resize((int(ph.width * k), int(ph.height * k)), Image.LANCZOS)
            total.alpha_composite(ph, (cx + (cw - ph.width) // 2, cy + (ch - ph.height) // 2))
        else:
            d.text((cx + cw // 2, cy + ch // 2), 'no photo', font=f, fill=(150, 146, 170), anchor='mm')
        pm = meta['people'][n]
        xs = [p[0] for p in pm['pts']]
        ys = [p[1] for p in pm['pts']]
        hx, hy = pm['head']
        top = min(ys) - 10
        bot = max(ys) + 10
        half = (bot - top) * 0.30
        av = im.crop((int(hx - half), int(top), int(hx + half), int(bot)))
        k = min((cw - 12) / av.width, (ch - 12) / av.height)
        av = av.resize((int(av.width * k), int(av.height * k)), Image.LANCZOS)
        total.alpha_composite(av, (cx + cw + (cw - av.width) // 2, cy + (ch - av.height) // 2))
        d.text((cx + cw, cy + ch + 8), pm['label'], font=f, fill=(40, 36, 60), anchor='ma')
    total.convert('RGB').save(out)


if __name__ == '__main__':
    cmd = sys.argv[1]
    if cmd == 'bg':
        size = (int(sys.argv[4]), int(sys.argv[5])) if len(sys.argv) > 5 else None
        bg(sys.argv[2], sys.argv[3], size)
    elif cmd == 'people':
        people(sys.argv[2], sys.argv[3], sys.argv[4])
    elif cmd == 'compare':
        compare(sys.argv[2], sys.argv[3])
