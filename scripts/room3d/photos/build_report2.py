"""Build the combined office-photo report (pass 1 photos 1-6 + pass 2 photos 07-16).

  python3 -I build_report2.py
Reads pass2/{poses.json, inv3d.json, master.json, inv/*.json}, ../poses.json (pass 1), lens-2026-12-09.json,
archive/pass1/report.json; writes report.html, report.json and web/*.jpg in design-shots/office-photos/2026-12-09/.
"""
import html, json, os, sys
import numpy as np
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '../../..'))
D = os.path.join(ROOT, 'design-shots/office-photos/2026-12-09')
P2 = os.path.join(D, 'pass2')
WEB = os.path.join(D, 'web')
sys.path.insert(0, HERE)
from pose import rot  # noqa: E402
from p2 import photo_path, SIZES  # noqa: E402

E = html.escape
NEW = ['07', '08', '09', '10', '11', '12', '13', '14', '15', '16']
OLD = ['1', '2', '3', '4', '5', '6']
ALL = OLD + NEW
CLS_COL = {'FIXED': '#e8590c', 'STATIC-DETAIL': '#1c7ed6', 'PERSON-SPECIFIC': '#ae3ec9', 'OMIT': '#868e96', 'SEMI': '#1c7ed6'}

CONF = {'1': 'high', '2': 'medium', '3': 'high', '4': 'high', '5': 'medium', '6': 'medium',
        '07': 'high', '08': 'medium', '09': 'medium-high', '10': 'medium', '11': 'high', '12': 'medium',
        '13': 'high', '14': 'medium-high', '15': 'high', '16': 'high'}
EVID = {
    '07': 'blend fits red wall, glass board, desk B edges, printer, box; bottle top triangulates with photo 10 (miss 1.7 cm)',
    '08': 'close-up, few landmarks (rack top, desk A corner, leg); chalk box triangulates with 09 at 6 cm',
    '09': 'blend fits desk A, rack, red wall board; red bottle triangulates with 07/10 at <= 11 cm',
    '10': 'steep top-down; fitted to red-wall board and desk items ray-cast from 07 (rms 10.6 px)',
    '11': 'whiteboard and window corners, red/north corner, desk E edge: rms 4.3 px with free hfov 101.3',
    '12': 'set by hand from the blend; lamp, calendar and NZXT box triangulate with 11/13/14 at <= 4.5 cm',
    '13': 'blend fits desks, BenQ, towers; lamp/BenQ/calendar triangulate at <= 4.5 cm',
    '14': 'blend fits desk D, monitors, cupboards; NZXT box triangulates with 11/12 at <= 4 cm',
    '15': 'ultra-wide, many lines (plumb fit 8 lines); lamp and BenQ triangulate at <= 4.5 cm',
    '16': 'blend fits pedestals, towers and desk C edge; BenQ top triangulates with 13/15 at 2.4 cm',
}
TITLES_NEW = {}

ANSWERS = [
    ('Ceiling step (soffit) and AC', 'Photo 15 (top right) shows the step above the east cupboards. Scan pick: underside at 2.48 m (lidar 2.5), front edge at z 3.05-3.2, so about 0.6-0.75 m deep along the door wall; the cupboards run up to it. The west half and the AC unit are not in any of the 16 photos.', '15, 14'),
    ('Window, sill, handle', 'x 2.43-3.58 (1.15 m), sill 0.82 m, top 2.38-2.41 m (photo 11 rays, matches lidar). White frame with two sashes; the right sash opens inwards (open in photo 11) with a white lever handle on its left stile at about 1.3 m. Light-wood sill. No radiator.', '11'),
    ('Orange bin', 'No orange bin on the floor in any photo (the floor under the window is always hidden by desks A/C). The only orange object there is a low round salmon-orange container on the sill at x 2.9 (#bf877a); it matches the lidar low top-view blob (x 2.78-3.0, z 0.02-0.25). See Q1.', '11'),
    ('Built-in cupboards', 'Both runs white, flush at z 3.80-3.85, full height to the soffit. East run (photos 14, 15): 2 door pairs centred x 4.26 and 5.33 (doors about 0.53 m), horizontal bar handles at 1.21-1.27 m, small round locks at 1.12-1.15 m, end panel at the east wall; a faint split near the top may be upper doors. West run (07, 09): same style, a lock and bar handles seen, door count not visible (shot S2).', '07, 09, 14, 15'),
    ('Chairs per seat vs owner list', 'All match the owner list. Sled base: 1 (photo 09 shows the tube loop under the seat), 7 (3, 07), 9 (11, 12, 13, 15). Red swivel: 2, 3, 6, 8. Black mesh swivel: 4, 5, 10. The red chairs have black plastic back shells and black arms.', '07-16'),
    ('Monitors per seat vs owner list', '1 LG black flat ultra-wide on a labelled box; 2 black curved; 3 black curved on desk C; 4 LG flat ultra-wide; 5 HP curved on the NZXT box; 6 curved ultra-wide with a silver (Dell) back; 7 black flat ~24 in with a round base, facing south (07, 09, 10: not in the owner list or the model); 8 and 10 black curved ultra-wides (owner ok); 9 none (owner ok). Plus the old Dell 4:3 on the Pi rack and the old BenQ 4:3 on the south pedestal. All desk monitors stand back to back near the desk joints (z 1.73 desk A, 1.93-1.97 desks C/D, 2.0-2.2 desks B/C/E), not mid-desk.', '07, 09-15'),
    ('Monitor risers', 'Seat 5: NZXT purple box, centre (5.67, 0.79, 1.94), about 45 x 13 x 25 cm (triangulated from 11, 12, 14). Seat 1: cardboard box with white, black and red labels at (0.55, 0.82, 1.70), about 40 x 14 x 25 cm (09, 10).', '09-14'),
    ('Lamps', 'White clamp lamp at the desk E east end: shade centre (5.66, 1.29, 2.38), triangulated from photos 11/12/13/15 (ray miss <= 4.5 cm), clamp near the east wall. Black clamp lamp on the desk A/B joint, west part, about (0.55, 1.1, 1.9) (photo 10; its warm glow on the red wall in 07).', '07, 10-15'),
    ('Whiteboard and glass boards', 'Whiteboard on the north wall x 0.45-2.01, y 0.90-1.92, aluminium frame, magnets, two photo cards and a round sticker top right. White glass boards with corner screws at desk height on three walls: red wall (top 1.16, bottom about 0.72, z 0.75-3.4), north wall (below the whiteboard and east of the window, top about 1.2), east wall (2 panels z 0.6-3.4, joint at 1.8, top 1.17-1.22, bottom 0.72).', '07, 09-15'),
    ('Wall sockets', 'On the red wall below the desk A west end, at about 0.45 m: one double socket by the desk leg (plugged) and one single white socket (photo 09). No other wall sockets visible (hidden behind desks).', '09'),
    ('Power strips', 'White floor strip by the desk A north-east leg next to the Pi rack (08); white strip in the desk A/B joint (10); orange USB hubs and strips on the desk C/E and D/E joints (11, 12, 14).', '08, 10-14'),
    ('Desk grommets', 'Desk C has two round grommets with a white ring near its west edge, at z about 1.38 and 2.62 (photos 1, 2, 15, 16). None seen on A, B, D, E (tops mostly covered).', '1, 2, 15, 16'),
    ('Desk legs', 'Grey square-tube metal legs at the corners with an apron rail under the top, light grey (#a7a6a2) (08, 12, 16).', '08, 12, 16'),
    ('Coat rack', 'Floor stand confirmed (photo 07): round grey base disc about 0.45 m, grey pole, white top with 6 arms, about 1.8 m, at (0.66, 3.48) next to the west cupboards.', '07, 09, 3, 4'),
    ('Wall stickers and pictures', 'Small picture on the red wall above the glass board (z 1.31, y 1.2; photos 09, 10). Small icon picture on the east wall at the board top (z 1.75, y 1.2; 13, 14, 15). Magnets and photo cards on the whiteboard (11). Stickers on the Pi rack (arm, Rocky Linux, slurm, cerebras, round purple, robot) and on the tree pedestal.', '09-15'),
]

DIFFS = [
    ('Christmas tree far too small', '3, 4, 5, 09, 10, 11', 'tree-desk', '0.34 m tree on a 0.75 m side desk', 'about 1.0 m tree in a cream tube pot on a 0.56 m grey pedestal, foliage top 1.62, yellow Star of David topper to about 1.9, blue and silver baubles', 'pass-1 fix still open'),
    ('Monitors: wrong set and wrong places', '07, 09-16', 'monitor-1..10', 'monitors mid-desk (z 1.43-1.59 / 2.21-2.37), monitor at seat 9, none at seat 7', 'back to back near the desk joints (z 1.73-2.2), seat 7 black flat 24 in, seat 9 none, risers at seats 1 and 5, seat 6 silver back', 'move monitors 0.15-0.35 m towards the joints; add monitor-7; drop monitor-9; add both risers'),
    ('plumjuice is a low wooden Pi rack', '3, 4, 6, 08, 09', 'plumjuice', 'metal shelf with purple crates, 1.1 m', 'pine box on casters, top 0.76, Pi cluster with blue fan HATs inside, old Dell 4:3 monitor, keyboard and chalk boxes on top', 'pass-1 fix still open'),
    ('Drawers column', '1, 13, 15, 16', 'drawers, pc-grecale, pc-maestrale', 'one cream block, towers inside', 'grey pedestal north (z 1.18-1.75), grecale, maestrale (z 1.78-2.2), grey pedestal south (2.2-2.76); PowerEdge T310 empty case at the north end; BenQ 4:3 on the south pedestal; switch and Dell keyboard on the towers', 'rebuild from the master list'),
    ('Door wall: built-in cupboards and soffit', '07, 09, 14, 15', 'wall-s', 'plain 0.38 m thick wall block, no doors or ceiling step', 'white full-height cupboards both sides of the door with bar handles and locks; ceiling step at 2.48 m, 0.6-0.75 m deep', 'add door fronts, handles, soffit'),
    ('Chair types per seat', '07-16', 'chair-1..10', 'check each chair style', 'sled 1, 7, 9; red swivel 2, 3, 6, 8; black mesh swivel 4, 5, 10; red chairs have black back shells', 'three chair models'),
    ('Printer on a grey pedestal, spool holder', '3, 4, 07, 10', 'printer', 'printer on an open metal stand', 'Bambu Lab enclosed printer (top 1.09) on a 0.56 m grey pedestal, spool on the west side, orange shark print on top', 'pass-1 fix still open'),
    ('side-desk is a tall cardboard box', '3, 4, 07', 'side-desk', 'side desk 0.85', 'BRT-labelled cardboard box, top 0.87, 3D prints and papers on top (permanent)', 'pass-1 fix still open'),
    ('Glass boards on three walls', '07, 09-15', 'wall panels', 'check extent and heights', 'red wall z 0.75-3.4; north wall below the whiteboard and east of the window; east wall 2 panels; all top 1.16-1.22, bottom 0.72', 'match heights and extents'),
    ('Clamp lamps', '07, 10-15', '(none)', 'no lamps', 'white clamp lamp at the desk E east end (shade 5.66, 1.29, 2.38); black clamp lamp on the desk A/B joint', 'add 2 lamps'),
    ('Tree pedestal 0.56 m', '3, 4, 6, 09', 'tree-desk', '0.75 m side desk', 'grey 3-drawer pedestal 0.56 m, stickers on its side', 'pass-1 fix still open'),
    ('Coat rack is a floor stand', '07, 3, 4', '(props)', 'looks like wall hooks', 'grey pole, round base disc, white 6-arm top, about 1.8 m', 'floor stand model'),
    ('Window details', '11', 'wall-n', 'plain opening', 'white frame, 2 sashes, lever handle, light-wood sill 0.82, orange container on the sill, no radiator', 'frame, handle, sill object'),
    ('Right desk block about 0.10 m further south', '2, 11, scan', 'desk-C, desk-D, desk-E', 'desks C/D/E at z 1.1-2.7', 'scan edge at 2.80', 'owner approved: move 0.10 m towards the door'),
    ('Whiteboard 0.22 m too far west', '3, 11, scan', 'whiteboard', 'whiteboard further west', 'x 0.45-2.01, y 0.90-1.92', 'pass-1 fix still open'),
]

SHOTS = [
    ('S1', 'Ceiling step and the AC unit', 'Stand at the window, face the door, phone at chest height, landscape, ultra-wide (0.6x). Tilt up so the whole ceiling step from the red wall to the east wall and the AC unit are in frame.'),
    ('S2', 'West cupboards (left of the door)', 'Stand next to the printer, face the door wall, phone at chest height, landscape, ultra-wide. Show all doors and handles from floor to ceiling step.'),
    ('S3', 'Under the window', 'Crouch at the north end of the passage (by the Pi rack), aim at the window wall below the sill, landscape, 1x. Show the floor under the window and the sill.'),
    ('S4', 'Seat 3 monitor front (optional)', 'Stand at the window next to desk C, face south, phone at chest height, portrait, 1x. Show the seat-3 monitor screen side and desk C north end.'),
]

QUESTIONS = [
    ('Q1', 'Is the orange bin the low round orange container on the window sill (red box)? Or is there a bin on the floor under the window?', 'Model it on the sill: round, about 20 cm wide and 8 cm high, colour #bf877a, at x 2.9.', 'questions/q1-orange-bin-sill-photo11.jpg'),
    ('Q2', 'Whose are the two laptops: the one at seat 2 used by the person sitting there (photo 4, red box) and the open one at the desk B west end, seat 6 (photo 07, red box)?', 'Treat both as person-specific (shown only when their owner sits there), like Chiara\'s LOQ. If one always stays on the desk, say so and it becomes static.', 'questions/q2a-laptop-seat2-photo4.jpg|questions/q2b-laptop-seat6-photo07.jpg'),
]


def facing(yaw):
    names = ['north', 'north-west', 'west', 'south-west', 'south', 'south-east', 'east', 'north-east']
    return names[int(((yaw % 360) + 22.5) // 45) % 8]


def web_img(src, name, maxw=1400):
    out = os.path.join(WEB, name)
    if not os.path.exists(out) or os.path.getmtime(out) < os.path.getmtime(src):
        im = Image.open(src).convert('RGB'); im.thumbnail((maxw, maxw), Image.LANCZOS); im.save(out, quality=82)
    return 'web/' + name


def lens_overlay(pid):
    f = os.path.join(P2, f'refined-{pid}.npy')
    if not os.path.exists(f): return None
    im = Image.open(photo_path(pid)).convert('RGB'); d = ImageDraw.Draw(im)
    for x, y in np.load(f): d.ellipse([x - 5, y - 5, x + 5, y + 5], outline=(255, 0, 60), width=3)
    im.thumbnail((1400, 1400)); im.save(os.path.join(WEB, f'lens-{pid}.jpg'), quality=82)
    return f'web/lens-{pid}.jpg'


def cam_dir(p):
    v = rot(p['yaw'], p['pitch'], p['roll']) @ np.array([0, 0, -1.0])
    return v


def coverage(poses):
    cells = []
    for zi in range(19):
        for xi in range(30):
            x, z = xi * 0.2 + 0.1, zi * 0.2 + 0.1
            n = []
            for pid, p in poses.items():
                w, h = SIZES[pid]
                c = rot(p['yaw'], p['pitch'], p['roll']).T @ (np.array([x, 0.8, z]) - np.array([p['x'], p['y'], p['z']]))
                if -c[2] < 0.15 or np.linalg.norm(c) > 6.5: continue
                f = (w / 2) / np.tan(np.radians(p['hfov']) / 2)
                u, v = w / 2 + f * c[0] / -c[2], h / 2 - f * c[1] / -c[2]
                if 0 <= u < w and 0 <= v < h: n.append(pid)
            cells.append((x, z, n))
    return cells


def plan_svg(master, poses, cells=None):
    s, pad = 100, 34
    W, H = 6.0 * s + 2 * pad, 4.65 * s + 2 * pad
    X = lambda x: pad + x * s
    Z = lambda z: pad + z * s
    o = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W:.0f} {H:.0f}" class="plan" role="img">']
    if cells:
        for x, z, n in cells:
            k = min(len(n), 6)
            o.append(f'<rect x="{X(x - 0.1):.1f}" y="{Z(z - 0.1):.1f}" width="20" height="20" class="cov c{k}"><title>{x:.1f}, {z:.1f}: {len(n)} photos ({", ".join(n)})</title></rect>')
    o.append(f'<rect x="{X(0)}" y="{Z(0)}" width="{6 * s}" height="{3.8 * s}" class="room"/>')
    o.append(f'<rect x="{X(2.45)}" y="{Z(3.8)}" width="{1.1 * s}" height="{0.8 * s}" class="room"/>')
    o.append(f'<rect x="{X(0)}" y="{Z(3.05)}" width="{6 * s}" height="{0.75 * s}" class="soffit"><title>ceiling step 2.48 m</title></rect>')
    o.append(f'<line x1="{X(0) + 2}" y1="{Z(0)}" x2="{X(0) + 2}" y2="{Z(3.8)}" class="redwall"/>')
    o.append(f'<line x1="{X(2.43)}" y1="{Z(0)}" x2="{X(3.58)}" y2="{Z(0)}" class="window"/>')
    for x0, x1 in ((0, 2.45), (3.55, 6.0)):
        o.append(f'<rect x="{X(x0)}" y="{Z(3.74)}" width="{(x1 - x0) * s}" height="6" class="cupb"/>')
    if not cells:
        for m in master:
            if not m.get('pos') or not m.get('size') or m['cls'] == 'OMIT': continue
            x, y, z = m['pos']; w, h, d = m['size']
            if w < 0.05 or d < 0.05 or w > 5 or m['key'] in ('ceiling', 'floor', 'soffit', 'desk-legs'): continue
            cls = 'obj ' + m['cls'].lower()
            o.append(f'<rect x="{X(x - w / 2):.1f}" y="{Z(z - d / 2):.1f}" width="{w * s:.1f}" height="{d * s:.1f}" class="{cls}"><title>{E(m["key"])}: {E(m["label"])}</title></rect>')
    for pid, p in poses.items():
        v = cam_dir(p); ang = np.arctan2(v[2], v[0]); half = np.radians(p['hfov'] / 2); r = 0.55
        cx, cz = X(p['x']), Z(p['z'])
        a1, a2 = ang - half, ang + half
        pts = f'{cx:.1f},{cz:.1f} {cx + r * s * np.cos(a1):.1f},{cz + r * s * np.sin(a1):.1f} {cx + r * s * np.cos(a2):.1f},{cz + r * s * np.sin(a2):.1f}'
        cls = 'cam new' if pid in NEW else 'cam old'
        o.append(f'<polygon points="{pts}" class="{cls}"/><circle cx="{cx:.1f}" cy="{cz:.1f}" r="4" class="{cls}"/>')
        o.append(f'<text x="{cx + 6:.1f}" y="{cz - 6:.1f}" class="camlabel">{pid}</text>')
    for t, x, z in (('window', 3.0, -0.12), ('door', 3.0, 4.5)):
        o.append(f'<text x="{X(x):.1f}" y="{Z(z):.1f}" class="lbl" text-anchor="middle">{t}</text>')
    o.append(f'<text x="{X(-0.12):.1f}" y="{Z(1.9):.1f}" class="lbl" text-anchor="middle" transform="rotate(-90 {X(-0.12):.1f} {Z(1.9):.1f})">red wall</text>')
    o.append('</svg>')
    return ''.join(o)


def main():
    os.makedirs(WEB, exist_ok=True)
    inv = json.load(open(os.path.join(P2, 'inv3d.json')))
    master = json.load(open(os.path.join(P2, 'master.json')))
    lens = json.load(open(os.path.join(HERE, 'lens-2026-12-09.json')))
    poses = {**json.load(open(os.path.join(D, 'poses.json'))), **json.load(open(os.path.join(P2, 'poses.json')))}
    poses = {k: poses[k] for k in ALL}
    old = json.load(open(os.path.join(D, 'archive/pass1/report.json')))
    titles = {k: old['photos'][k]['title'] for k in OLD}
    for n in NEW: titles[n] = json.load(open(os.path.join(P2, 'inv', n + '.json')))['title']
    byphoto = {k: [r for r in inv if r['photo'] == k] for k in ALL}
    cells = coverage(poses)

    # images
    imgs = {}
    for pid in ALL:
        sub = P2 if pid in NEW else D
        v = {'photo': web_img(photo_path(pid), f'photo-{pid}.jpg', 1600)}
        for kind in ('render', 'blend'):
            for src in ('room', 'scan'):
                f = os.path.join(sub, f'{kind}-{pid}-{src}.png')
                if os.path.exists(f): v[f'{kind}-{src}'] = web_img(f, f'{kind}-{pid}-{src}.jpg')
        if pid in NEW:
            lo = lens_overlay(pid)
            if lo: v['lens-lines'] = lo
        imgs[pid] = v

    # lens rows
    def lens_txt(pid):
        if pid in OLD: return 'screenshot PNG, rectilinear assumed, hfov fitted'
        L = lens.get(pid)
        if not L: return 'rectilinear (no straight lines to fit)'
        return f"rectilinear: plumb-line fit picks no correction ({L['n_lines']} lines, rms {L['rms_px']} px; division k1 {L['div1_k1']})"

    rows = []
    for pid in ALL:
        p = poses[pid]
        rows.append(f"<tr><td>{pid}</td><td>{E(titles[pid])}</td><td>{p['x']:.2f}</td><td>{p['y']:.2f}</td><td>{p['z']:.2f}</td>"
                    f"<td>{p['yaw']:.0f} ({facing(p['yaw'])})</td><td>{p['pitch']:.0f}</td><td>{p['roll']:.1f}</td><td>{p['hfov']:.1f}</td>"
                    f"<td>{E(lens_txt(pid))}</td><td class='conf {CONF[pid].split('-')[0]}'>{CONF[pid]}</td><td>{E(EVID.get(pid, old['photos'][pid]['landmarks'] if pid in OLD else ''))}</td></tr>")

    cards = []
    for pid in ALL:
        w, h = SIZES[pid]
        boxes = []
        for r in byphoto[pid]:
            x0, y0, x1, y1 = r['box']; c = CLS_COL.get(r['cls'], '#888'); cl = r['cls'].lower()
            boxes.append(f'<g class="b {cl}"><rect x="{x0}" y="{y0}" width="{x1 - x0}" height="{y1 - y0}" stroke="{c}"/>'
                         f'<text x="{x0 + 6}" y="{y0 + 30}" fill="{c}">{E(r["id"].split("-")[1])}</text></g>')
        btns = ''.join(f'<button data-src="{E(v)}" class="{"on" if k == "photo" else ""}">{E(k)}</button>' for k, v in imgs[pid].items())
        und = '<p class="note">Undistorted = original: the phone already delivers rectilinear images (plumb-line check, toggle "lens-lines" where available).</p>' if pid in NEW else ''
        trs = ''.join(f"<tr><td>{E(r['id'])}</td><td>{E(r['label'])}</td><td><span class='tag {r['cls'].lower()}'>{E(r['cls'])}</span>{(' ' + E(r['person'])) if r.get('person') else ''}</td>"
                      f"<td>{E(r['node'])}</td><td>{', '.join(f'{v:.2f}' for v in r['xyz']) if r.get('xyz') else '-'}</td>"
                      f"<td><span class='sw' style='background:{r['hex']}'></span>{r['hex']}</td><td>{', '.join(map(str, r['box']))}</td></tr>" for r in byphoto[pid])
        cards.append(f"""<article class="card" id="photo-{pid}"><h3>Photo {pid}: {E(titles[pid])}</h3>
<div class="views">{btns}</div>
<figure class="stack"><img src="{imgs[pid]['photo']}" alt="Photo {pid}" loading="lazy" width="{w}" height="{h}">
<svg viewBox="0 0 {w} {h}" class="boxes" preserveAspectRatio="none">{''.join(boxes)}</svg></figure>{und}
<details><summary>Inventory ({len(byphoto[pid])} items; box = original photo px, xyz = scan pick)</summary>
<table class="inv"><thead><tr><th>id</th><th>object</th><th>class</th><th>model node</th><th>xyz (m)</th><th>colour</th><th>box</th></tr></thead><tbody>{trs}</tbody></table></details></article>""")

    mrows = ''.join(
        f"<tr data-cls='{m['cls'].lower()}'><td>{E(m['key'])}</td><td>{E(m['label'])}</td><td><span class='tag {m['cls'].lower()}'>{E(m['cls'])}</span>{(' ' + E(m['person'])) if m['person'] else ''}</td>"
        f"<td>{E(m['seat'])}</td><td>{E(m['node'])}</td><td>{', '.join(f'{v:.2f}' for v in m['pos']) if m.get('pos') else '-'}</td>"
        f"<td>{' x '.join(f'{v:.2f}' for v in m['size']) if m.get('size') else '-'}</td><td>{('<span class=sw style=background:' + m['hex'] + '></span>' + m['hex']) if m.get('hex') else '-'}</td>"
        f"<td>{', '.join(m['photos'])}</td><td>{E(m['source'])}{('; ' + E(m['note'])) if m['note'] else ''}</td></tr>" for m in master)

    ans = ''.join(f'<div class="ans"><h3>{E(t)}</h3><p>{E(x)}</p><p class="ph">Photos: {E(p)}</p></div>' for t, x, p in ANSWERS)
    dif = ''.join(f"<tr><td>{i}</td><td><b>{E(t)}</b><br><small>photos {E(ph)}; node {E(n)}</small></td><td>{E(mo)}</td><td>{E(re)}</td><td>{E(fx)}</td></tr>" for i, (t, ph, n, mo, re, fx) in enumerate(DIFFS, 1))
    sh = ''.join(f'<li><b>{s} {E(w)}.</b> {E(h)}</li>' for s, w, h in SHOTS)
    qs = ''.join(f'<div class="q"><h3>{q} {E(t)}</h3><p><b>Recommendation:</b> {E(r)}</p>' + ''.join(f'<img src="{c}" alt="crop for {q}" loading="lazy">' for c in crop.split('|')) + '</div>' for q, t, r, crop in QUESTIONS)
    covn = [len(n) for _, _, n in cells]
    covtxt = f'{sum(1 for k in covn if k == 0)} of {len(covn)} floor cells (0.2 m, at desk height, occlusion ignored) are in no photo; {sum(1 for k in covn if k >= 2)} are in two or more.'
    nclass = {c: sum(1 for m in master if m['cls'] == c) for c in ('FIXED', 'STATIC-DETAIL', 'PERSON-SPECIFIC', 'OMIT')}

    page = f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Room 310 photo recognition</title><style>
:root{{--bg:#f7f6f3;--fg:#1d1d1f;--mut:#6b6b70;--card:#fff;--line:#deddd8;--acc:#c2255c}}
@media (prefers-color-scheme:dark){{:root{{--bg:#151517;--fg:#ececee;--mut:#9a9aa2;--card:#1f1f23;--line:#34343a;--acc:#f06595}}}}
*{{box-sizing:border-box}} body{{margin:0;background:var(--bg);color:var(--fg);font:15px/1.5 system-ui,sans-serif}}
main{{max-width:1300px;margin:0 auto;padding:16px}} h1{{font-size:26px;margin:8px 0}} h2{{margin-top:36px;border-bottom:1px solid var(--line);padding-bottom:4px}}
table{{border-collapse:collapse;width:100%;font-size:13px}} th,td{{border-bottom:1px solid var(--line);padding:4px 6px;text-align:left;vertical-align:top}}
.wrap{{overflow-x:auto}} .card{{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:12px;margin:16px 0}}
.stack{{position:relative;margin:8px 0;max-width:900px}} .stack img{{width:100%;height:auto;display:block;border-radius:6px}}
.stack svg{{position:absolute;inset:0;width:100%;height:100%}} .b rect{{fill:none;stroke-width:5}} .b text{{font:bold 34px system-ui;paint-order:stroke;stroke:#000;stroke-width:5px}}
body.hide-fixed .b.fixed, body.hide-static-detail .b.static-detail, body.hide-person-specific .b.person-specific, body.hide-omit .b.omit, body.hide-semi .b.semi{{display:none}}
body.noboxes .boxes{{display:none}} .views button{{margin:2px;border:1px solid var(--line);background:var(--bg);color:var(--fg);border-radius:6px;padding:3px 8px;cursor:pointer}} .views button.on{{background:var(--acc);color:#fff}}
.toolbar{{position:sticky;top:0;background:var(--bg);padding:8px 0;z-index:5;border-bottom:1px solid var(--line);display:flex;flex-wrap:wrap;gap:12px;font-size:13px}}
.tag{{font-size:11px;padding:1px 5px;border-radius:4px;color:#fff;white-space:nowrap}} .tag.fixed{{background:#e8590c}} .tag.static-detail,.tag.semi{{background:#1c7ed6}} .tag.person-specific{{background:#ae3ec9}} .tag.omit{{background:#868e96}}
.sw{{display:inline-block;width:12px;height:12px;border-radius:3px;margin-right:4px;vertical-align:middle;border:1px solid var(--line)}}
.plan{{width:100%;max-width:820px;background:var(--card);border:1px solid var(--line);border-radius:8px}} .room{{fill:none;stroke:var(--fg);stroke-width:2}}
.soffit{{fill:#868e96;opacity:.18}} .redwall{{stroke:#a61e1e;stroke-width:5}} .window{{stroke:#4dabf7;stroke-width:6}} .cupb{{fill:#adb5bd}}
.obj{{stroke:var(--mut);stroke-width:.6;fill-opacity:.16}} .obj.fixed{{fill:#e8590c}} .obj.static-detail{{fill:#1c7ed6}} .obj.person-specific{{fill:#ae3ec9}}
.cam.old{{fill:#2f9e44;fill-opacity:.25;stroke:#2f9e44}} .cam.new{{fill:#c2255c;fill-opacity:.22;stroke:#c2255c}} .camlabel{{font:bold 12px system-ui;fill:var(--fg)}} .lbl{{font:12px system-ui;fill:var(--mut)}}
.cov{{stroke:none}} .c0{{fill:#e03131;opacity:.35}} .c1{{fill:#f08c00;opacity:.35}} .c2{{fill:#fab005;opacity:.35}} .c3{{fill:#94d82d;opacity:.35}} .c4,.c5,.c6{{fill:#2f9e44;opacity:.4}}
.conf.high{{color:#2f9e44;font-weight:600}} .conf.medium{{color:#f08c00;font-weight:600}} .note,.ph{{color:var(--mut);font-size:13px}}
.ans{{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:8px 12px;margin:8px 0}} .ans h3,.q h3{{margin:2px 0;font-size:15px}}
.q{{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:10px 12px;margin:10px 0}} .q img{{max-width:100%;width:440px;margin:4px 6px 0 0;border-radius:6px}}
input[type=search]{{padding:4px 8px;border:1px solid var(--line);border-radius:6px;background:var(--card);color:var(--fg)}}
</style></head><body><main>
<h1>Room 310: photo recognition, passes 1 + 2</h1>
<p>16 photos (1-6 pass 1, 07-16 pass 2). Frame: metres, origin = inside corner of the window wall (north, z = 0) and the red wall (west, x = 0); x east, y up, z south towards the door; yaw 0 = facing north, 90 = west, 180 = south, 270 = east; pitch negative = looking down.
Master list: {len(master)} objects ({nclass['FIXED']} fixed, {nclass['STATIC-DETAIL']} static details, {nclass['PERSON-SPECIFIC']} person-specific, {nclass['OMIT']} omit group). Built {E(__import__('datetime').date.today().isoformat())} by scripts/room3d/photos/build_report2.py.</p>
<div class="toolbar"><label><input type="checkbox" id="nob"> hide boxes</label>
<label><input type="checkbox" data-cls="hide-fixed"> hide FIXED</label><label><input type="checkbox" data-cls="hide-static-detail"> hide STATIC</label>
<label><input type="checkbox" data-cls="hide-person-specific"> hide PERSON</label><label><input type="checkbox" data-cls="hide-omit" checked> hide OMIT</label>
<a href="#poses">poses</a><a href="#plan">plan</a><a href="#answers">answers</a><a href="#diffs">differences</a><a href="#master">master list</a><a href="#photos">photos</a><a href="#shots">shots</a><a href="#questions">questions</a></div>
<h2 id="poses">Camera poses</h2><div class="wrap"><table><thead><tr><th>#</th><th>view</th><th>x</th><th>y</th><th>z</th><th>yaw</th><th>pitch</th><th>roll</th><th>hfov</th><th>lens</th><th>confidence</th><th>evidence</th></tr></thead><tbody>{''.join(rows)}</tbody></table></div>
<p class="note">Pass-1 poses unchanged: a re-solve with phone field-of-view values (pass2/pass1-recheck-phonefov.json) gave equal or worse residuals, except photo 5, which has too few landmarks to prefer either.</p>
<h2 id="plan">Floor plan with 16 cameras</h2><p class="note">Green = pass 1, red = pass 2. Boxes = master objects (orange fixed, blue static, purple person-specific). Grey band = ceiling step.</p>{plan_svg(master, poses)}
<h3>Coverage map</h3><p class="note">{E(covtxt)} Red = no photo, orange 1, yellow 2, green 3+. Hover a cell for the photo list.</p>{plan_svg(master, poses, cells)}
<h2 id="answers">Answers from the photos</h2>{ans}
<h2 id="diffs">Top 15 differences vs the current model, by visibility in the app</h2><div class="wrap"><table><thead><tr><th>#</th><th>difference</th><th>model now</th><th>real</th><th>fix</th></tr></thead><tbody>{dif}</tbody></table></div>
<h2 id="master">Master object list</h2><p><input type="search" id="mf" placeholder="filter (e.g. seat 5, lamp, person)"></p>
<div class="wrap"><table id="mt"><thead><tr><th>key</th><th>object</th><th>class</th><th>seat / desk</th><th>room.glb node</th><th>position x, y, z</th><th>size w x h x d</th><th>colour</th><th>photos</th><th>source, notes</th></tr></thead><tbody>{mrows}</tbody></table></div>
<h2 id="photos">Photos</h2>{''.join(cards)}
<h2 id="shots">Remaining shot list (only what is still missing)</h2><ol>{sh}</ol>
<h2 id="questions">Questions for the owner</h2>{qs}
</main><script>
document.querySelectorAll('.card').forEach(c=>{{const img=c.querySelector('img');const svg=c.querySelector('.boxes');c.querySelectorAll('.views button').forEach(b=>b.addEventListener('click',()=>{{img.src=b.dataset.src;svg.style.display=b.textContent==='photo'?'':'none';c.querySelectorAll('.views button').forEach(x=>x.classList.toggle('on',x===b));}}));}});
document.querySelectorAll('[data-cls]').forEach(cb=>{{const f=()=>document.body.classList.toggle(cb.dataset.cls,cb.checked);cb.addEventListener('change',f);f();}});
document.getElementById('nob').addEventListener('change',e=>document.body.classList.toggle('noboxes',e.target.checked));
document.getElementById('mf').addEventListener('input',e=>{{const q=e.target.value.toLowerCase();document.querySelectorAll('#mt tbody tr').forEach(r=>r.style.display=r.textContent.toLowerCase().includes(q)?'':'none');}});
</script></body></html>"""
    open(os.path.join(D, 'report.html'), 'w').write(page)

    rep = {'date': '2026-12-09', 'frame': 'metres; x east (room x), y up, z south towards the door; origin = window wall / red wall inside corner; yaw 0 = facing north, 90 = west, 180 = south, 270 = east; pitch negative = down',
           'photos': {pid: {'file': os.path.relpath(photo_path(pid), ROOT), 'size': list(SIZES[pid]), 'title': titles[pid], 'pose': poses[pid],
                            'facing': facing(poses[pid]['yaw']), 'lens': lens_txt(pid), 'confidence': CONF[pid], 'evidence': EVID.get(pid, ''),
                            'images': imgs[pid], 'inventory': byphoto[pid]} for pid in ALL},
           'master': master, 'answers': [dict(topic=t, answer=x, photos=p) for t, x, p in ANSWERS],
           'differences': [dict(rank=i, title=t, photos=ph, nodes=n, model=mo, real=re, fix=fx) for i, (t, ph, n, mo, re, fx) in enumerate(DIFFS, 1)],
           'coverage': {'summary': covtxt, 'cells': [dict(x=x, z=z, photos=n) for x, z, n in cells]},
           'shots': [dict(id=s, what=w, how=h) for s, w, h in SHOTS],
           'questions': [dict(id=q, question=t, recommendation=r, crops=c.split('|')) for q, t, r, c in QUESTIONS]}
    json.dump(rep, open(os.path.join(D, 'report.json'), 'w'), indent=1)
    print('wrote report.html, report.json;', covtxt)


if __name__ == '__main__':
    main()
