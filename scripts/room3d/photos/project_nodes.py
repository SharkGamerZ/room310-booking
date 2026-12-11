"""Project room.glb node boxes into each photo with its solved pose.
Usage: python3 -I project_nodes.py room.glb poses.json photodir outdir
Writes outdir/nodes-<id>.png (photo with node boxes) and outdir/node-boxes.json.
Sub-parts of merged nodes (props, walls) are split by material, see PARTS."""
import json, struct, sys, os
import numpy as np
from PIL import Image, ImageDraw
sys.path.insert(0, os.path.dirname(__file__))
from pose import rot, D

SIZES = {'1': (1200, 1600), '2': (1200, 1600), '3': (1600, 1200), '4': (1600, 1200), '5': (1200, 1600), '6': (1200, 1600)}
# (label, node, material) for parts of merged nodes worth their own box.
PARTS = [('whiteboard', 'wall-n', 'habbo-board'), ('window', 'wall-n', 'habbo-alu'), ('radiator', 'wall-n', 'habbo-radiator'),
         ('panel-w (red wall glass board)', 'wall-w', 'habbo-panel'), ('panel-e', 'wall-e', 'habbo-panel'),
         ('built-in cupboards', 'wall-s', 'habbo-cupb'), ('door', 'wall-s', 'habbo-glass'),
         ('coat rack', 'props', 'habbo-wood'), ('box NW corner', 'props', 'habbo-card'),
         ('tree (model)', 'tree-desk', 'habbo-tree'), ('tree star', 'tree-desk', 'habbo-star')]
SKIP = {'floor', 'floor-recess', 'wall-e-low', 'wall-n-low', 'wall-s-low', 'wall-w-low', 'props', 'desk-kit'}

def glb(path):
    data = open(path, 'rb').read(); n = struct.unpack('<I', data[12:16])[0]
    return json.loads(data[20:20 + n])

def boxes(g):
    out = {}
    for n in g['nodes']:
        if 'mesh' not in n: continue
        name = n['name']; t = np.array(n.get('translation', [0, 0, 0]))
        lo = np.full(3, np.inf); hi = -lo
        for p in g['meshes'][n['mesh']]['primitives']:
            a = g['accessors'][p['attributes']['POSITION']]
            mn, mx = np.array(a['min']) + t, np.array(a['max']) + t
            lo = np.minimum(lo, mn); hi = np.maximum(hi, mx)
            mat = g['materials'][p['material']]['name'] if 'material' in p else ''
            for label, node, m in PARTS:
                if node == name and m == mat:
                    k = label
                    if k in out:
                        out[k] = (np.minimum(out[k][0], mn), np.maximum(out[k][1], mx))
                    else:
                        out[k] = (mn, mx)
        if name not in SKIP and not name.startswith('wall-'):
            out[name] = (lo, hi)
    return out

def project(pose, P, w, h):
    R = rot(pose['yaw'], pose['pitch'], pose['roll'])
    c = R.T @ (P - np.array([pose['x'], pose['y'], pose['z']]))
    f = (w / 2) / np.tan(pose['hfov'] * D / 2)
    if -c[2] < 0.05: return None
    return (w / 2 + f * c[0] / -c[2], h / 2 - f * c[1] / -c[2])

def main():
    g = glb(sys.argv[1]); poses = json.load(open(sys.argv[2])); photodir, outdir = sys.argv[3:5]
    bx = boxes(g); result = {}
    for pid, pose in poses.items():
        w, h = SIZES[pid]
        im = Image.open(os.path.join(photodir, f'photo-{pid}.png')).convert('RGB')
        d = ImageDraw.Draw(im); res = {}
        pp = os.path.join(outdir, f'pos-{pid}-room.png')
        pos = None
        if os.path.exists(pp):
            a = np.asarray(Image.open(pp).convert('RGB')).astype(float) / 255
            valid = a.sum(axis=2) > 0
            pos = np.stack([a[..., 0] * 6.5, a[..., 1] * 3, a[..., 2] * 6 - 1], axis=2)
        for name, (lo, hi) in bx.items():
            pts = [project(pose, np.array([x, y, z]), w, h) for x in (lo[0], hi[0]) for y in (lo[1], hi[1]) for z in (lo[2], hi[2])]
            if any(p is None for p in pts):
                continue  # partly behind the camera: skip
            xs = [p[0] for p in pts]; ys = [p[1] for p in pts]
            x0, x1, y0, y1 = max(min(xs), 0), min(max(xs), w), max(min(ys), 0), min(max(ys), h)
            if x1 - x0 < 8 or y1 - y0 < 8: continue
            full = (max(xs) - min(xs)) * (max(ys) - min(ys))
            vis = (x1 - x0) * (y1 - y0) / full if full else 0
            entry = {'box': [round(x0), round(y0), round(x1), round(y1)], 'inFrame': round(vis, 2)}
            if pos is not None:
                m = np.all((pos >= lo - 0.03) & (pos <= hi + 0.03), axis=2) & valid
                if m.sum() < 30:
                    continue  # hidden behind other geometry
                ys_, xs_ = np.nonzero(m); k = w / pos.shape[1]
                entry['visibleBox'] = [int(xs_.min() * k), int(ys_.min() * k), int((xs_.max() + 1) * k), int((ys_.max() + 1) * k)]
                entry['visiblePx'] = int(m.sum() * k * k)
                x0, y0, x1, y1 = entry['visibleBox']
            res[name] = entry
            d.rectangle([x0, y0, x1, y1], outline=(255, 0, 255), width=3)
            d.text((x0 + 4, y0 + 4), name, fill=(255, 255, 0))
        im.thumbnail((1000, 1000)); im.save(os.path.join(outdir, f'nodes-{pid}.png'))
        result[pid] = res
    json.dump(result, open(os.path.join(outdir, 'node-boxes.json'), 'w'), indent=1)

if __name__ == '__main__':
    main()
