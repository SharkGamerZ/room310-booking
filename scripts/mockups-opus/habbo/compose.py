"""Builds the deliverables in design-shots/mockups-opus/habbo/full/ from the
painted passes (art.png + post.json written by full_post.py).

Run: python3 compose.py <passroot>
"""
import json
import os
import sys

from PIL import Image, ImageDraw, ImageFont

PR = sys.argv[1]
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '../../..'))
OUT = os.path.join(ROOT, 'design-shots/mockups-opus/habbo/full')
os.makedirs(OUT, exist_ok=True)
BG = (200, 203, 195)
FB = '/usr/share/fonts/TTF/DejaVuSans-Bold.ttf'
FR = '/usr/share/fonts/TTF/DejaVuSans.ttf'
font = lambda size, bold=True: ImageFont.truetype(FB if bold else FR, size)
INK = (43, 47, 54)


def art(name):
    return Image.open(os.path.join(PR, name, 'art.png')).convert('RGB'), json.load(open(os.path.join(PR, name, 'post.json')))


def up(im, k):
    return im.resize((im.width * k, im.height * k), Image.NEAREST)


# 1. room views
for v in range(4):
    a, _ = art(f'room-{v}-640x400')
    up(a, 2).save(os.path.join(OUT, f'room-view{v}.png'))

# 3. zooms: crops of view 0 at x4
a0, j0 = art('room-0-640x400')
for name, reg in (('zoom-left', 'left'), ('zoom-right', 'right')):
    x0, y0, x1, y1 = j0['regions'][reg]
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    cw, ch = 1280 // 4, 800 // 4
    l = int(round(cx - cw / 2))
    t = int(round(cy - ch / 2))
    l = max(0, min(a0.width - cw, l))
    t = max(0, min(a0.height - ch, t))
    up(a0.crop((l, t, l + cw, t + ch)), 4).save(os.path.join(OUT, f'{name}.png'))

# 2. phone: room fitted to the width, with a minimal header and who-is-in list
ap, jp = art('room-0-390x844')
ph = Image.new('RGB', (390, 844), (241, 239, 232))
d = ImageDraw.Draw(ph)
d.text((20, 22), 'Room 310', font=font(26), fill=INK)
d.text((20, 58), 'Mon 8 Dec  ·  10:00', font=font(15, False), fill=(96, 100, 106))
# crop the art to its content rows
px = ap.load()
rows = [y for y in range(ap.height) if any(px[x, y] != BG for x in range(0, ap.width, 2))]
top, bot = rows[0], rows[-1]
room = ap.crop((0, top - 4, 390, bot + 5))
card = Image.new('RGB', (390, room.height), BG)
card.paste(room, (0, 0))
ph.paste(card, (0, 96))
y = 96 + room.height + 18
d.text((20, y), 'In the room now', font=font(15), fill=INK)
y += 28
who = [('1', 'Lorenzo'), ('2', 'Matteo'), ('3', 'Chiara'), ('4', 'Francesco'), ('5', 'Vladimiro'), ('6', 'Elia'),
       ('7', 'Marco'), ('8', 'Andrea'), ('9', 'free'), ('10', 'Taha')]
for i, (n, nm) in enumerate(who):
    cx = 20 + (i % 2) * 180
    cy = y + (i // 2) * 26
    free = nm == 'free'
    d.rounded_rectangle((cx, cy, cx + 26, cy + 22), 6, fill=(87, 160, 92) if free else (59, 64, 72))
    d.text((cx + 13, cy + 11), n, font=font(12), fill=(255, 255, 255), anchor='mm')
    d.text((cx + 36, cy + 3), nm, font=font(14, not free), fill=(87, 140, 92) if free else INK)
y += 5 * 26 + 4
d.text((20, y), 'Visiting: De Sensi, Saverio', font=font(13, False), fill=(96, 100, 106))
# booking card: fills the rest of the screen
y += 26
d.rounded_rectangle((14, y, 376, 830), 16, fill=(255, 255, 255), outline=(222, 219, 210))
d.text((32, y + 14), 'Seat 9 is free', font=font(18), fill=INK)
d.text((32, y + 38), 'Desk E  ·  black chair  ·  monitor', font=font(13, False), fill=(96, 100, 106))
days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']
for i, dn in enumerate(days):
    x = 32 + i * 66
    sel = i == 0
    d.rounded_rectangle((x, y + 62, x + 58, y + 90), 9, fill=(59, 64, 72) if sel else (241, 239, 232))
    d.text((x + 29, y + 76), dn, font=font(13), fill=(255, 255, 255) if sel else INK, anchor='mm')
# hour bar 08-20 with the chosen range
bx0, bx1, by = 32, 268, y + 104
d.rounded_rectangle((bx0, by, bx1, by + 12), 6, fill=(231, 228, 219))
hx = lambda h: bx0 + (bx1 - bx0) * (h - 8) / 12
d.rounded_rectangle((hx(10), by, hx(18), by + 12), 6, fill=(87, 160, 92))
for h in (8, 12, 16, 20):
    d.text((hx(h), by + 18), f'{h:02d}', font=font(11, False), fill=(120, 124, 128), anchor='mt')
d.text((282, by - 3), '10 - 18', font=font(14), fill=INK)
d.rounded_rectangle((32, by + 38, 358, by + 78), 12, fill=(87, 160, 92))
d.text((195, by + 58), 'Book seat 9', font=font(16), fill=(255, 255, 255), anchor='mm')
ph.save(os.path.join(OUT, 'room-phone.png'))

# 4. people sheet at x3 with names
K = 3
apl, jpl = art('people-0-480x360')
sheet = up(apl, K)
LEFT = 150
canvas = Image.new('RGB', (sheet.width + LEFT, sheet.height + 20), BG)
canvas.paste(sheet, (LEFT, 0))
d = ImageDraw.Draw(canvas)
rowy = {}
for p in jpl['people']:
    fx, fy = p['feet'][0] * K + LEFT, p['feet'][1] * K
    d.text((fx, fy + 22), p['name'], font=font(14), fill=INK, anchor='mt')
    rowy.setdefault(p['row'], []).append(fy)
labels = ['3/4 front,\nfacing left', '3/4 front,\nfacing right', 'back']
for r, ys in rowy.items():
    yy = sum(ys) / len(ys)
    d.multiline_text((16, yy - 140), labels[r], font=font(15), fill=(96, 100, 106), spacing=4)
canvas.save(os.path.join(OUT, 'people.png'))

# 5. compare: photo crop next to the avatar (front, facing left), same cell height
G7 = os.path.join(ROOT, 'scan/people/group-7.png')
SC = os.path.join(ROOT, 'scan/people/sc25-3.png')
CROPS = {
    'lorenzo': (SC, (372, 228, 518, 602)), 'matteo': (G7, (110, 190, 480, 1333)), 'chiara': (G7, (405, 360, 645, 1300)),
    'francesco': (G7, (775, 130, 1095, 1300)), 'vladimiro': (G7, (1030, 215, 1300, 1310)), 'elia': (G7, (580, 230, 850, 1300)),
    'marco': (G7, (1255, 230, 1565, 1300)), 'andrea': (G7, (1500, 225, 1830, 1333)), 'taha': None,
    'desensi': (SC, (245, 185, 398, 602)), 'saverio': (SC, (490, 238, 628, 602)),
}
NOTES = {'francesco': 'photo: graduation day suit', 'taha': 'no photo yet'}
CH = 330
cells = []
boxes = jpl['boxes']
for p in jpl['people']:
    if p['row'] != 0:
        continue
    key = p['base']
    b = boxes[p['key']]
    av = up(apl.crop((b[0] - 2, b[1] - 2, b[2] + 3, b[3] + 3)), K)
    crop = CROPS[key]
    if crop:
        ph_ = Image.open(crop[0]).convert('RGB').crop(crop[1])
        ph_ = ph_.resize((round(ph_.width * CH / ph_.height), CH), Image.LANCZOS)
    else:
        ph_ = None
    w = (ph_.width if ph_ else 0) + av.width + 30
    cell = Image.new('RGB', (max(w, 200), CH + 52), BG)
    x = 10
    if ph_:
        cell.paste(ph_, (x, 0))
        x += ph_.width + 10
    else:
        dd = ImageDraw.Draw(cell)
        dd.rectangle((x, 0, x + 110, CH), outline=(150, 153, 146), width=2)
        dd.text((x + 55, CH / 2), 'no photo', font=font(13, False), fill=(110, 113, 108), anchor='mm')
        x += 120
    cell.paste(av, (x, CH - av.height))
    dd = ImageDraw.Draw(cell)
    dd.text((10, CH + 8), p['name'], font=font(17), fill=INK)
    if key in NOTES:
        dd.text((10, CH + 30), NOTES[key], font=font(11, False), fill=(96, 100, 106))
    cells.append(cell)
cols = 4
rows_ = [cells[i:i + cols] for i in range(0, len(cells), cols)]
Wc = max(sum(c.width for c in r) + 20 * (len(r) + 1) for r in rows_)
Hc = sum(max(c.height for c in r) + 24 for r in rows_) + 20
cmp_ = Image.new('RGB', (Wc, Hc), BG)
y = 20
for r in rows_:
    x = 20
    for c in r:
        cmp_.paste(c, (x, y))
        x += c.width + 20
    y += max(c.height for c in r) + 24
cmp_.save(os.path.join(OUT, 'compare.png'))
print('wrote', OUT)
