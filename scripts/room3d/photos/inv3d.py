"""Pass 2: 3D position, rough size and colour for every inventory box.

  python3 -I inv3d.py            -> pass2/inv3d.json

Boxes: pass2/inv/<id>.json (display px, multiply by 1/boxscale) for photos 07-16, report.json inventory for 1-6.
Position = median scan xyz (pos-<id>-scan.png, colour-coded world xyz, see pick.py) over the inner 40 % of the box;
size = 10-90 percentile spread of those points (a lower bound for objects with background inside the box).
Colour = median photo colour over the inner 30 %.
"""
import json, os, sys
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '../../..'))
P1 = os.path.join(ROOT, 'design-shots/office-photos/2026-12-09')
P2 = os.path.join(P1, 'pass2')
sys.path.insert(0, HERE)
from p2 import photo_path  # noqa: E402


def decode(a):
    a = a.astype(float)
    xyz = np.stack([a[..., 0] / 255 * 6.5, a[..., 1] / 255 * 3, a[..., 2] / 255 * 6 - 1], -1)
    valid = a.sum(-1) > 0
    return xyz, valid


def inner(box, f):
    x0, y0, x1, y1 = box; cx, cy = (x0 + x1) / 2, (y0 + y1) / 2; w, h = (x1 - x0) * f / 2, (y1 - y0) * f / 2
    return cx - w, cy - h, cx + w, cy + h


PERSON = {'p1-13': 'Marco', 'p1-16': 'Marco', 'p4-22': 'Andrea', 'p2-14': 'Chiara', 'p4-21': '? (Q2)', 'p3-20': '? (Q2)', 'p5-08': '? (Q2)'}


def items():
    out = []
    for n in ['07', '08', '09', '10', '11', '12', '13', '14', '15', '16']:
        d = json.load(open(os.path.join(P2, 'inv', n + '.json'))); s = 1 / d.get('boxscale', 1)
        for it in d['items']:
            iid, label, box, node, cls, who = it
            out.append(dict(id=iid, photo=n, label=label, box=[round(v * s) for v in box], node=node, cls=cls, person=who))
    rep = json.load(open(os.path.join(P1, 'archive/pass1/report.json')))
    for n, p in rep['photos'].items():
        for it in p['inventory']:
            cls, who = it['class'], PERSON.get(it['id'], '')
            if who: cls = 'PERSON-SPECIFIC'
            elif cls == 'SEMI': cls = 'STATIC-DETAIL'  # owner 2026-12-09: every SEMI item is static unless person-specific
            out.append(dict(id=it['id'], photo=n, label=it['label'], box=it['box'], node=it['node'], cls=cls, person=who))
    return out


def main():
    cache = {}
    res = []
    for it in items():
        n = it['photo']
        if n not in cache:
            ph = Image.open(photo_path(n)).convert('RGB')
            pf = os.path.join(P2, f'pos-{n}-scan.png')
            pos = np.asarray(Image.open(pf).convert('RGB')) if os.path.exists(pf) else None
            cache[n] = (np.asarray(ph), pos)
        ph, pos = cache[n]
        H, W = ph.shape[:2]
        x0, y0, x1, y1 = [int(round(v)) for v in inner(it['box'], 0.3)]
        x0, x1 = max(0, x0), min(W, max(x1, x0 + 1)); y0, y1 = max(0, y0), min(H, max(y1, y0 + 1))
        c = np.median(ph[y0:y1, x0:x1].reshape(-1, 3), 0).astype(int)
        it['hex'] = '#%02x%02x%02x' % tuple(c)
        if pos is not None:
            s = pos.shape[1] / W
            bx = [int(round(v * s)) for v in inner(it['box'], 0.4)]
            bx[2] = max(bx[2], bx[0] + 1); bx[3] = max(bx[3], bx[1] + 1)
            xyz, valid = decode(pos[max(0, bx[1]):bx[3], max(0, bx[0]):bx[2]])
            pts = xyz[valid]
            if len(pts) >= 3:
                it['xyz'] = [round(float(v), 2) for v in np.median(pts, 0)]
                lo, hi = np.percentile(pts, 10, 0), np.percentile(pts, 90, 0)
                it['spread'] = [round(float(v), 2) for v in hi - lo]
                it['n'] = int(len(pts))
        res.append(it)
    json.dump(res, open(os.path.join(P2, 'inv3d.json'), 'w'), indent=0)
    print(len(res), 'items,', sum('xyz' in r for r in res), 'with xyz')


if __name__ == '__main__':
    main()
