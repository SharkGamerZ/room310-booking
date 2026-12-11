"""Camera pose from photo landmarks (numpy Levenberg-Marquardt, no OpenCV).

Usage: python3 -I pose.py landmarks.json [photo-id ...]
landmarks.json: { "<id>": { "w": 1600, "h": 1200, "init": {x,y,z,yaw,pitch,roll,hfov},
   "fix": ["hfov"], "points": [[u, v, X, Y, Z, "label"]], "lines": [[u, v, X1,Y1,Z1, X2,Y2,Z2, "label"]] } }
Frame: three.js (x east, y up, z south). yaw 0 = facing north, 90 = west, 180 = south, 270 = east.
Rotation order YXZ like the render page (three.js camera looks down -Z).
Prints the pose and per-landmark residuals in pixels; writes <file>.solved.json.
"""
import json, sys
import numpy as np

KEYS = ['x', 'y', 'z', 'yaw', 'pitch', 'roll', 'hfov']
D = np.pi / 180

def rot(yaw, pitch, roll):
    cy, sy = np.cos(yaw * D), np.sin(yaw * D)
    cp, sp = np.cos(pitch * D), np.sin(pitch * D)
    cr, sr = np.cos(roll * D), np.sin(roll * D)
    Ry = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]])
    Rx = np.array([[1, 0, 0], [0, cp, -sp], [0, sp, cp]])
    Rz = np.array([[cr, -sr, 0], [sr, cr, 0], [0, 0, 1]])
    return Ry @ Rx @ Rz

def project(p, P, w, h):
    R = rot(p['yaw'], p['pitch'], p['roll'])
    c = (R.T @ (np.asarray(P, float) - np.array([p['x'], p['y'], p['z']])))
    f = (w / 2) / np.tan(p['hfov'] * D / 2)
    zc = -c[2]
    if zc <= 1e-3:
        zc = 1e-3
    return np.array([w / 2 + f * c[0] / zc, h / 2 - f * c[1] / zc])

def residuals(p, spec):
    w, h = spec['w'], spec['h']
    r = []
    for u, v, X, Y, Z, *_ in spec.get('points', []):
        r.extend(project(p, (X, Y, Z), w, h) - (u, v))
    for u, v, X1, Y1, Z1, X2, Y2, Z2, *_ in spec.get('lines', []):
        a = project(p, (X1, Y1, Z1), w, h); b = project(p, (X2, Y2, Z2), w, h)
        d = b - a; n = np.array([-d[1], d[0]]) / (np.linalg.norm(d) + 1e-9)
        r.append(float(n @ (np.array([u, v]) - a)))
    return np.array(r)

def solve(spec):
    p = dict(spec['init'])
    free = [k for k in KEYS if k not in spec.get('fix', [])]
    lam = 1e-2
    for _ in range(300):
        r0 = residuals(p, spec); e0 = r0 @ r0
        J = np.zeros((len(r0), len(free)))
        for j, k in enumerate(free):
            q = dict(p); step = 1e-4 if k in 'xyz' else 1e-3
            q[k] += step
            J[:, j] = (residuals(q, spec) - r0) / step
        A = J.T @ J; g = J.T @ r0
        while True:
            dx = -np.linalg.solve(A + lam * np.diag(np.diag(A) + 1e-9), g)
            q = dict(p)
            for j, k in enumerate(free):
                q[k] += dx[j]
            e1 = residuals(q, spec); e1 = e1 @ e1
            if e1 < e0:
                p = q; lam = max(lam / 3, 1e-7); break
            lam *= 4
            if lam > 1e8: break
        if lam > 1e8 or abs(e0 - e1) < 1e-6 * max(e0, 1): break
    return p

def main():
    path = sys.argv[1]
    data = json.load(open(path))
    ids = sys.argv[2:] or list(data)
    outp = path.replace('.json', '.solved.json')
    try:
        out = json.load(open(outp))
    except (OSError, ValueError):
        out = {}
    for pid in ids:
        spec = data[pid]
        p = solve(spec)
        r = residuals(p, spec)
        print(f"== {pid}: " + ' '.join(f"{k}={p[k]:.3f}" for k in KEYS) + f"  rms={np.sqrt(np.mean(r**2)):.1f}px n={len(r)}")
        i = 0
        for pt in spec.get('points', []):
            print(f"   pt  {pt[-1] if isinstance(pt[-1], str) else '':28s} du={r[i]:7.1f} dv={r[i+1]:7.1f}"); i += 2
        for ln in spec.get('lines', []):
            print(f"   ln  {ln[-1] if isinstance(ln[-1], str) else '':28s} d={r[i]:7.1f}"); i += 1
        out[pid] = {k: round(float(p[k]), 4) for k in KEYS}
    json.dump(out, open(outp, 'w'), indent=1)

if __name__ == '__main__':
    main()
