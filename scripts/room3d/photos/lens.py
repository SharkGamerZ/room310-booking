"""Plumb-line lens fit and undistortion (numpy only).

Models (normalised coords p = (u - cx, v - cy) / R, R = half diagonal of the photo, centre fixed):
  div   : p_u = p_d / (1 + k1 r^2 + k2 r^4)            (division model, barrel => k1 < 0)
  fish  : p_u = p_d * tan(r / F) / (r / F)              (equidistant fisheye, F = focal / R)
Undistorted image: same pixel scale as the photo at the centre (s), canvas sized so the photo's
edge midpoints touch the canvas edges (the bowed-out corners are cropped).

Usage:
  python3 -I lens.py fit lines.json pid [model ...]      refine the hand-given polylines on the photo, fit,
                                                         print residuals, store the best in lens.json
  python3 -I lens.py undistort pid out.jpg               write the undistorted photo
  python3 -I lens.py u2d pid u,v ...                     undistorted px -> original px
  python3 -I lens.py d2u pid u,v ...                     original px -> undistorted px
lines.json: { pid: { "photo": path, "lines": { name: [[u, v], ...] } } }  (rough points along straight edges)
"""
import json, os, sys
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
LENS = os.path.join(HERE, 'lens-2026-12-09.json')


def gray(path):
    a = np.asarray(Image.open(path).convert('L')).astype(float)
    # light blur 3x3 box twice
    for _ in range(2):
        p = np.pad(a, 1, mode='edge')
        a = sum(p[i:i + a.shape[0], j:j + a.shape[1]] for i in range(3) for j in range(3)) / 9
    return a


def bilinear(a, x, y):
    h, w = a.shape
    x = np.clip(x, 0, w - 1.001); y = np.clip(y, 0, h - 1.001)
    x0 = np.floor(x).astype(int); y0 = np.floor(y).astype(int); fx = x - x0; fy = y - y0
    return (a[y0, x0] * (1 - fx) * (1 - fy) + a[y0, x0 + 1] * fx * (1 - fy) +
            a[y0 + 1, x0] * (1 - fx) * fy + a[y0 + 1, x0 + 1] * fx * fy)


def refine(a, pts, step=12, search=14):
    """Sample the polyline, snap each sample to the strongest edge along the local normal."""
    pts = np.asarray(pts, float); out = []
    for i in range(len(pts) - 1):
        p, q = pts[i], pts[i + 1]; L = np.linalg.norm(q - p)
        t = (q - p) / L; n = np.array([-t[1], t[0]])
        for s in np.arange(0, L, step):
            c = p + t * s
            offs = np.arange(-search, search + 0.5, 0.5)
            xs = c[0] + n[0] * offs; ys = c[1] + n[1] * offs
            prof = bilinear(a, xs, ys)
            g = np.abs(np.gradient(prof))
            k = int(np.argmax(g))
            if g[k] < 4:  # too weak: skip
                continue
            out.append(c + n * offs[k])
    return np.array(out)


def norm(pid_meta, uv):
    w, h = pid_meta['w'], pid_meta['h']; R = np.hypot(w, h) / 2
    return (np.asarray(uv, float) - [w / 2, h / 2]) / R, R


def d2u_norm(model, prm, p):
    r = np.linalg.norm(p, axis=-1, keepdims=True)
    if model in ('div', 'div1'):
        k1, k2 = (prm[0], prm[1] if len(prm) > 1 else 0.0)
        return p / (1 + k1 * r ** 2 + k2 * r ** 4)
    if model == 'fish':
        F, = prm
        t = r / F
        f = np.where(t < 1e-6, 1.0, np.tan(np.minimum(t, 1.5)) / np.maximum(t, 1e-6))
        return p * f
    if model == 'none':
        return p
    raise ValueError(model)


def u2d_norm(model, prm, pu):
    ru = np.linalg.norm(pu, axis=-1, keepdims=True)
    if model == 'none':
        return pu
    if model == 'fish':
        F, = prm
        rd = F * np.arctan(ru / F)
    else:
        k1, k2 = (prm[0], prm[1] if len(prm) > 1 else 0.0)
        rd = ru.copy()
        for _ in range(30):  # Newton on g(rd) = rd / (1 + k1 rd^2 + k2 rd^4) - ru
            den = 1 + k1 * rd ** 2 + k2 * rd ** 4
            g = rd / den - ru
            dg = (den - rd * (2 * k1 * rd + 4 * k2 * rd ** 3)) / den ** 2
            rd = rd - g / dg
    return pu * np.where(ru < 1e-9, 1.0, rd / np.maximum(ru, 1e-9))


def line_cost(model, prm, lines_n):
    res = []
    for P in lines_n:
        U = d2u_norm(model, prm, P)
        m = U.mean(axis=0); _, _, vt = np.linalg.svd(U - m)
        res.append((U - m) @ vt[1])
    return np.concatenate(res)


def fit(model, lines_n):
    if model == 'none':
        return []
    x = {'div': np.array([-0.05, 0.0]), 'div1': np.array([-0.05]), 'fish': np.array([1.2])}[model]
    lam = 1e-3
    for _ in range(200):
        r0 = line_cost(model, x, lines_n); e0 = r0 @ r0
        J = np.zeros((len(r0), len(x)))
        for j in range(len(x)):
            q = x.copy(); q[j] += 1e-5
            J[:, j] = (line_cost(model, q, lines_n) - r0) / 1e-5
        A = J.T @ J; g = J.T @ r0
        while True:
            dx = -np.linalg.solve(A + lam * np.diag(np.diag(A) + 1e-12), g)
            e1 = line_cost(model, x + dx, lines_n); e1 = e1 @ e1
            if e1 < e0:
                x = x + dx; lam = max(lam / 3, 1e-9); break
            lam *= 4
            if lam > 1e9: break
        if lam > 1e9 or abs(e0 - e1) < 1e-10 * max(e0, 1e-12): break
    return [float(v) for v in x]


def load_lens():
    try:
        return json.load(open(LENS))
    except (OSError, ValueError):
        return {}


def canvas(meta):
    """Output canvas size and scale for the undistorted image."""
    w, h = meta['w'], meta['h']; R = np.hypot(w, h) / 2
    ex = d2u_norm(meta['model'], meta['params'], np.array([[w / 2 / R, 0.0]]))[0, 0] * R
    ey = d2u_norm(meta['model'], meta['params'], np.array([[0.0, h / 2 / R]]))[0, 1] * R
    s = min(1.0, 1500 / ex)  # cap the half-width at 1500 px
    return int(round(2 * ex * s)), int(round(2 * ey * s)), s


def d2u(meta, uv):
    p, R = norm(meta, uv)
    W, H, s = canvas(meta)
    return d2u_norm(meta['model'], meta['params'], p) * R * s + [W / 2, H / 2]


def u2d(meta, uv):
    W, H, s = canvas(meta); w, h = meta['w'], meta['h']; R = np.hypot(w, h) / 2
    pu = (np.asarray(uv, float) - [W / 2, H / 2]) / (R * s)
    return u2d_norm(meta['model'], meta['params'], pu) * R + [w / 2, h / 2]


def undistort(meta, src, out):
    im = np.asarray(Image.open(src).convert('RGB')).astype(float)
    W, H, s = canvas(meta)
    yy, xx = np.mgrid[0:H, 0:W]
    uv = u2d(meta, np.stack([xx + 0.5, yy + 0.5], axis=-1).reshape(-1, 2)) - 0.5
    res = np.zeros((H * W, 3))
    for c in range(3):
        res[:, c] = bilinear(im[..., c], uv[:, 0], uv[:, 1])
    inside = (uv[:, 0] >= 0) & (uv[:, 0] <= meta['w'] - 1) & (uv[:, 1] >= 0) & (uv[:, 1] <= meta['h'] - 1)
    res[~inside] = 0
    Image.fromarray(res.reshape(H, W, 3).clip(0, 255).astype(np.uint8)).save(out, quality=88)
    return W, H


def main():
    cmd = sys.argv[1]
    lens = load_lens()
    if cmd == 'fit':
        spec = json.load(open(sys.argv[2]))[sys.argv[3]]; pid = sys.argv[3]
        models = sys.argv[4:] or ['none', 'div1', 'div', 'fish']
        im = Image.open(spec['photo']); w, h = im.size
        a = gray(spec['photo'])
        lines = {k: refine(a, v, search=spec.get("search", 14)) for k, v in spec["lines"].items()}
        meta0 = {'w': w, 'h': h}
        lines_n = [norm(meta0, P)[0] for P in lines.values() if len(P) >= 4]
        R = np.hypot(w, h) / 2
        best = None; k1_info = (0.0, 0.0)
        for m in models:
            prm = fit(m, lines_n)
            r = line_cost(m, prm, lines_n) * R
            rms = float(np.sqrt(np.mean(r ** 2)))
            per = []
            for k, P in lines.items():
                if len(P) < 4: continue
                rr = line_cost(m, prm, [norm(meta0, P)[0]]) * R
                per.append(f'{k}:{np.sqrt(np.mean(rr ** 2)):.1f}({len(P)})')
            print(f'{pid} {m:5s} params={np.round(prm, 5).tolist()} rms={rms:.2f}px  ' + ' '.join(per))
            # a model with more parameters must cut the residual by 20 % and 0.5 px to be chosen
            if best is None or rms < min(best[2] * 0.8, best[2] - 0.5):
                best = (m, prm, rms)
            if m == 'div1':
                k1_info = (prm[0], rms)
        m, prm, rms = best
        rms0 = float(np.sqrt(np.mean((line_cost('none', [], lines_n) * R) ** 2)))
        meta = {'w': w, 'h': h, 'model': m, 'params': prm, 'rms_px': round(rms, 2), 'rms_none_px': round(rms0, 2),
                'div1_k1': round(k1_info[0], 4), 'div1_rms_px': round(k1_info[1], 2),
                'n_lines': len(lines_n), 'n_points': int(sum(len(P) for P in lines_n))}
        W, H, s = canvas(meta)
        meta.update(canvas=[W, H], scale=round(s, 4))
        # edge / corner displacement (how strong the distortion is)
        ex = d2u(meta, [[w, h / 2]])[0][0] - W / 2
        meta['edge_stretch'] = round(float(ex / (s * w / 2)), 4)
        lens[pid] = meta
        json.dump(lens, open(LENS, 'w'), indent=1)
        print('chosen', pid, meta)
        np.save(os.path.join(os.path.dirname(sys.argv[2]), f'refined-{pid}.npy'), np.concatenate([P for P in lines.values() if len(P)]))
    elif cmd == 'undistort':
        print(undistort(lens[sys.argv[2]], sys.argv[3] if len(sys.argv) > 4 else lens[sys.argv[2]].get('photo'), sys.argv[-1]))
    elif cmd in ('u2d', 'd2u'):
        meta = lens[sys.argv[2]]
        f = u2d if cmd == 'u2d' else d2u
        for a in sys.argv[3:]:
            u, v = map(float, a.split(','))
            r = f(meta, [[u, v]])[0]
            print(a, '->', f'{r[0]:.1f},{r[1]:.1f}')


if __name__ == '__main__':
    main()
