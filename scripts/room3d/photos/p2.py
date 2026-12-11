"""Pass-2 helpers for the 2026-12-09 photos 07-16 (and pass-1 photos 1-6).

  python3 -I p2.py jobs ids... [--src room,scan] [--pos] [--scale 0.5] [--poses file]  -> writes pass2/jobs.json
  python3 -I p2.py blend ids... [--poses file]           -> pass2/blend-<id>-<src>.png (photo 50% + render)
  python3 -I p2.py ray id u,v axis=value ...             -> ray hit with an axis plane (photo px)
  python3 -I p2.py tri id:u,v id:u,v ...                 -> least-squares 3D point from several photos
  python3 -I p2.py proj id x,y,z ...                     -> photo px of 3D points
Photos are rectilinear (see lens-2026-12-09.json), so photo px = undistorted px.
"""
import json, os, sys
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '../../..'))
OUT = os.path.join(ROOT, 'design-shots/office-photos/2026-12-09/pass2')
sys.path.insert(0, HERE)
from pose import rot, D, project  # noqa: E402

NEW = ['07', '08', '09', '10', '11', '12', '13', '14', '15', '16']
SIZES = {'1': (1200, 1600), '2': (1200, 1600), '3': (1600, 1200), '4': (1600, 1200), '5': (1200, 1600), '6': (1200, 1600)}
for n in NEW:
    SIZES[n] = Image.open(os.path.join(ROOT, f'scan/office/2026-12-09/photo-{n}.jpg')).size


def photo_path(pid):
    return os.path.join(ROOT, f'scan/office/2026-12-09/photo-{pid}.' + ('jpg' if len(pid) == 2 else 'png'))


def poses(path=None):
    return json.load(open(path or os.path.join(OUT, 'poses.json')))


def ray(p, pid, u, v):
    w, h = SIZES[pid]; f = (w / 2) / np.tan(p['hfov'] * D / 2)
    d = rot(p['yaw'], p['pitch'], p['roll']) @ np.array([(u - w / 2) / f, -(v - h / 2) / f, -1.0])
    return np.array([p['x'], p['y'], p['z']]), d / np.linalg.norm(d)


def arg(name, default=None):
    if name in sys.argv:
        i = sys.argv.index(name); v = sys.argv[i + 1]; del sys.argv[i:i + 2]; return v
    return default


def main():
    pfile = arg('--poses'); srcs = arg('--src', 'room,scan').split(','); scale = float(arg('--scale', '0.5'))
    pos = '--pos' in sys.argv
    if pos: sys.argv.remove('--pos')
    cmd, rest = sys.argv[1], sys.argv[2:]
    P = poses(pfile)
    if cmd == 'jobs':
        jobs = []
        for pid in rest:
            w, h = SIZES[pid]
            for src in srcs:
                prm = dict(P[pid]); prm.update(src=src, w=round(w * scale), h=round(h * scale))
                if pos: prm['pos'] = '1'
                tag = f'pos-{pid}-{src}' if pos else f'render-{pid}-{src}'
                jobs.append({'out': os.path.relpath(os.path.join(OUT, tag + '.png'), ROOT), 'params': prm})
        json.dump(jobs, open(os.path.join(OUT, 'jobs.json'), 'w'))
        print(len(jobs), 'jobs')
    elif cmd == 'blend':
        for pid in rest:
            ph = Image.open(photo_path(pid)).convert('RGB')
            for src in srcs:
                f = os.path.join(OUT, f'render-{pid}-{src}.png')
                if not os.path.exists(f): continue
                r = Image.open(f).convert('RGB')
                Image.blend(ph.resize(r.size, Image.LANCZOS), r, 0.5).save(os.path.join(OUT, f'blend-{pid}-{src}.png'))
    elif cmd == 'ray':
        pid = rest[0]; u, v = map(float, rest[1].split(','))
        c, d = ray(P[pid], pid, u, v)
        for spec in rest[2:]:
            ax, val = spec.split('='); i = 'xyz'.index(ax); t = (float(val) - c[i]) / d[i]
            print(rest[1], spec, '->', np.round(c + t * d, 3), f'dist={t:.2f}')
    elif cmd == 'tri':
        A = np.zeros((3, 3)); b = np.zeros(3); rays = []
        for a in rest:
            pid, uv = a.split(':'); u, v = map(float, uv.split(','))
            c, d = ray(P[pid], pid, u, v); rays.append((c, d))
            M = np.eye(3) - np.outer(d, d); A += M; b += M @ c
        X = np.linalg.solve(A, b)
        miss = [float(np.linalg.norm((np.eye(3) - np.outer(d, d)) @ (X - c))) for c, d in rays]
        print('xyz =', np.round(X, 3), 'ray miss (m):', np.round(miss, 3))
    elif cmd == 'proj':
        pid = rest[0]; w, h = SIZES[pid]
        for a in rest[1:]:
            X = np.array(list(map(float, a.split(','))))
            print(a, '->', np.round(project(P[pid], X, w, h), 1))


if __name__ == '__main__':
    main()
