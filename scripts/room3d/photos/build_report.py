"""Build the office-photo recognition report.

Usage: python3 -I build_report.py <data.json> <outdir> <photodir>
Reads outdir/poses.json, outdir/room-nodes.json, outdir/node-boxes.json and the renders in
outdir; writes outdir/photo-N.jpg, outdir/floorplan.svg, outdir/report.html, outdir/report.json.
"""
import html
import json
import math
import os
import sys

from PIL import Image

SIZES = {'1': (1200, 1600), '2': (1200, 1600), '3': (1600, 1200), '4': (1600, 1200), '5': (1200, 1600), '6': (1200, 1600)}
CLASS_COL = {'FIXED': '#e8590c', 'SEMI': '#1c7ed6', 'OMIT': '#868e96'}
CAM_COL = ['#c2255c', '#2f9e44', '#1971c2', '#e8590c', '#7048e8', '#0c8599']


def facing(yaw):
    names = ['north', 'north-west', 'west', 'south-west', 'south', 'south-east', 'east', 'north-east']
    return names[int(((yaw % 360) + 22.5) // 45) % 8]


def floorplan(nodes, parts, measured, poses):
    s = 100  # px per metre
    pad = 30
    W, H = 6.0 * s + 2 * pad, 4.7 * s + 2 * pad

    def X(x):
        return pad + x * s

    def Z(z):
        return pad + z * s

    out = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W:.0f} {H:.0f}" class="plan" role="img" '
           'aria-label="Top view of room 310 with the six camera positions">']
    out.append(f'<rect x="{X(0)}" y="{Z(0)}" width="{6 * s}" height="{3.8 * s}" class="room"/>')
    out.append(f'<rect x="{X(2.35)}" y="{Z(3.8)}" width="{1.3 * s}" height="{0.85 * s}" class="room"/>')
    out.append(f'<rect x="{X(0)}" y="{Z(0)}" width="{0.09 * s}" height="{3.8 * s}" class="redwall"/>')

    def rect(x0, z0, x1, z1, cls, label=None, title=None):
        t = f'<title>{html.escape(title)}</title>' if title else ''
        out.append(f'<rect x="{X(x0):.1f}" y="{Z(z0):.1f}" width="{(x1 - x0) * s:.1f}" height="{(z1 - z0) * s:.1f}" class="{cls}">{t}</rect>')
        if label:
            out.append(f'<text x="{X((x0 + x1) / 2):.1f}" y="{Z((z0 + z1) / 2) + 3:.1f}" class="lbl">{html.escape(label)}</text>')

    for key, v in nodes.items():
        name = v['name']
        if v['min'] is None or name.startswith(('wall', 'floor', 'props', 'desk-kit')):
            continue
        x0, _, z0 = v['min']
        x1, _, z1 = v['max']
        cls = 'n-desk' if name.startswith('desk') else 'n-chair' if name.startswith('chair') else \
            'n-mon' if name.startswith(('monitor', 'laptop')) else 'n-obj'
        lab = name.replace('desk-', '') if name.startswith('desk') else name.replace('chair-', '') if name.startswith('chair') else \
            None if name.startswith(('monitor', 'laptop', 'pc-')) else name
        rect(x0, z0, x1, z1, cls, lab, f'model node {name}')
    for name, (lo, hi) in parts.items():
        rect(lo[0], lo[2], hi[0], hi[2], 'n-part', None, f'model part {name}')
    for mid, label, (x0, z0, x1, z1), note in measured:
        rect(x0, z0, x1, z1, 'meas', None, f'{label}: {note}')
    out.append(f'<text x="{X(3.0)}" y="{Z(-0.08)}" class="cap">window wall (north)</text>')
    out.append(f'<text x="{X(3.0)}" y="{Z(4.6)}" class="cap">door</text>')
    out.append(f'<text x="{X(-0.18)}" y="{Z(1.9)}" class="cap" transform="rotate(-90 {X(-0.18)} {Z(1.9)})">red wall (west)</text>')
    for i, (pid, p) in enumerate(sorted(poses.items())):
        col = CAM_COL[i % len(CAM_COL)]
        cx, cz = p['x'], p['z']
        half = p['hfov'] / 2
        L = 1.6
        pts = [(X(cx), Z(cz))]
        for a in (p['yaw'] - half, p['yaw'] + half):
            r = math.radians(a)
            pts.append((X(cx - math.sin(r) * L), Z(cz - math.cos(r) * L)))
        poly = ' '.join(f'{a:.1f},{b:.1f}' for a, b in pts)
        out.append(f'<polygon points="{poly}" fill="{col}" fill-opacity="0.16" stroke="{col}" stroke-width="1.2"/>')
        out.append(f'<circle cx="{X(cx):.1f}" cy="{Z(cz):.1f}" r="10" fill="{col}"/>')
        out.append(f'<text x="{X(cx):.1f}" y="{Z(cz) + 4:.1f}" class="cam">{pid}</text>')
    out.append('</svg>')
    return '\n'.join(out)


def main():
    data_path, outdir, photodir = sys.argv[1:4]
    data = json.load(open(data_path))
    poses = json.load(open(os.path.join(outdir, 'poses.json')))
    nodes = json.load(open(os.path.join(outdir, 'room-nodes.json')))
    node_boxes = json.load(open(os.path.join(outdir, 'node-boxes.json')))
    sys.path.insert(0, os.path.dirname(__file__))
    import project_nodes  # noqa: F401  (PARTS and box helper)
    g = project_nodes.glb(os.path.join(outdir, 'room-snapshot.glb'))
    allboxes = project_nodes.boxes(g)
    parts = {k: ([float(a) for a in v[0]], [float(a) for a in v[1]]) for k, v in allboxes.items() if k in {p[0] for p in project_nodes.PARTS}}

    for pid in SIZES:
        src = os.path.join(photodir, f'photo-{pid}.png')
        dst = os.path.join(outdir, f'photo-{pid}.jpg')
        Image.open(src).convert('RGB').save(dst, quality=84)

    svg = floorplan(nodes, parts, data['measured'], poses)
    open(os.path.join(outdir, 'floorplan.svg'), 'w').write(svg)

    # report.json for the modelling round
    rep = {'date': data['date'], 'frame': 'metres; three.js x = room x (east), z = room y (south), y up; '
           'yaw 0 = facing north (window), 90 = west (red wall), 180 = south (door), 270 = east; '
           'pitch negative = looking down; hfov = horizontal field of view of the photo as stored',
           'photos': {}, 'measured': data['measured'], 'differences': data['differences'],
           'uncovered': data['uncovered'], 'shots': data['shots'], 'questions': data['questions']}
    for pid, ph in data['photos'].items():
        w, h = SIZES[pid]
        rep['photos'][pid] = {
            'file': f'scan/office/2026-12-09/photo-{pid}.png', 'size': [w, h], 'title': ph['title'],
            'pose': poses[pid], 'facing': ph['faces'], 'confidence': ph['confidence'], 'landmarks': ph['landmarks'],
            'inventory': [{'id': i, 'label': lab, 'box': box, 'node': node, 'class': cls} for i, lab, box, node, cls in ph['inventory']],
            'modelNodesInView': node_boxes.get(pid, {})}
    json.dump(rep, open(os.path.join(outdir, 'report.json'), 'w'), indent=1)

    counts = {pid: {c: sum(1 for x in ph['inventory'] if x[4] == c) for c in ('FIXED', 'SEMI', 'OMIT')} for pid, ph in data['photos'].items()}

    # HTML
    E = html.escape
    sec = []
    for pid in sorted(data['photos']):
        ph = data['photos'][pid]
        p = poses[pid]
        w, h = SIZES[pid]
        orient = 'portrait' if h > w else 'landscape'
        boxes = []
        for i, lab, (x0, y0, x1, y1), node, cls in ph['inventory']:
            n = i.split('-')[1]
            boxes.append(f'<g class="bx {cls}"><rect x="{x0}" y="{y0}" width="{x1 - x0}" height="{y1 - y0}"/>'
                         f'<rect class="tag" x="{x0}" y="{y0}" width="{22 + 11 * len(n)}" height="30"/>'
                         f'<text x="{x0 + 6}" y="{y0 + 22}">{n}</text><title>{E(i)} {E(lab)}</title></g>')
        nb = []
        for name, e in node_boxes.get(pid, {}).items():
            x0, y0, x1, y1 = e.get('visibleBox', e['box'])
            nb.append(f'<g class="nb"><rect x="{x0}" y="{y0}" width="{x1 - x0}" height="{y1 - y0}"/>'
                      f'<text x="{x0 + 6}" y="{y1 - 8}">{E(name)}</text></g>')
        rows = ''.join(
            f'<tr class="r-{cls}"><td>{E(i)}</td><td>{E(lab)}</td><td><code>{x0},{y0},{x1},{y1}</code></td>'
            f'<td>{E(node) or "<span class=dim>none</span>"}</td><td><span class="chip {cls}">{cls}</span></td></tr>'
            for i, lab, (x0, y0, x1, y1), node, cls in ph['inventory'])
        c = counts[pid]
        sec.append(f'''
<section class="photo" id="photo-{pid}">
  <h2><span class="num" style="background:{CAM_COL[int(pid) - 1]}">{pid}</span> {E(ph['title'])}</h2>
  <div class="grid {orient}">
    <figure class="ov">
      <div class="stack" style="aspect-ratio:{w}/{h}">
        <img src="photo-{pid}.jpg" alt="Photo {pid}" loading="lazy">
        <svg viewBox="0 0 {w} {h}" class="boxes">{''.join(boxes)}</svg>
        <svg viewBox="0 0 {w} {h}" class="nodes">{''.join(nb)}</svg>
      </div>
      <figcaption>Photo {pid}, numbered boxes = inventory (toggle above)</figcaption>
    </figure>
    <figure><img src="render-{pid}-room.png" alt="room.glb rendered from pose {pid}" loading="lazy"><figcaption>Current room.glb from the same pose and FOV</figcaption></figure>
    <figure class="bl"><img class="b-room" src="blend-{pid}-room.png" alt="50% blend photo and model" loading="lazy">
      <img class="b-scan" src="blend-{pid}-scan.png" alt="50% blend photo and lidar scan" loading="lazy">
      <figcaption>50% blend: <span class="b-room">photo + model</span><span class="b-scan">photo + lidar scan (pose check)</span></figcaption></figure>
  </div>
  <div class="meta">
    <table class="pose"><tbody>
      <tr><th>Position x, z</th><td>{p['x']:.2f} m, {p['z']:.2f} m</td></tr>
      <tr><th>Height y</th><td>{p['y']:.2f} m</td></tr>
      <tr><th>Facing</th><td>{E(ph['faces'])} (yaw {p['yaw']:.0f}&deg;)</td></tr>
      <tr><th>Pitch, roll</th><td>{p['pitch']:.0f}&deg;, {p['roll']:.0f}&deg;</td></tr>
      <tr><th>Horizontal FOV</th><td>{p['hfov']:.1f}&deg; ({orient}, {w}x{h})</td></tr>
      <tr><th>Confidence</th><td><b>{E(ph['confidence'])}</b></td></tr>
      <tr><th>Matched on</th><td>{E(ph['landmarks'])}</td></tr>
      <tr><th>Counts</th><td>FIXED {c['FIXED']}, SEMI {c['SEMI']}, OMIT {c['OMIT']}</td></tr>
    </tbody></table>
    <details><summary>Inventory ({len(ph['inventory'])} objects)</summary>
      <div class="scroll"><table class="inv"><thead><tr><th>Id</th><th>Object</th><th>Box (px)</th><th>room.glb node</th><th>Class</th></tr></thead>
      <tbody>{rows}</tbody></table></div></details>
  </div>
</section>''')

    diffs = ''.join(
        f'<li><h3>{d["rank"]}. {E(d["title"])}</h3><p class="dim">Photos {E(d["photos"])} &middot; node {E(d["nodes"])}</p>'
        f'<dl><dt>Model</dt><dd>{E(d["model"])}</dd><dt>Real</dt><dd>{E(d["real"])}</dd><dt>Fix</dt><dd>{E(d["fix"])}</dd></dl></li>'
        for d in data['differences'])
    shots = ''.join(f'<li><b>{E(s["id"])} {E(s["what"])}.</b> {E(s["how"])}</li>' for s in data['shots'])
    unc = ''.join(f'<li>{E(u)}</li>' for u in data['uncovered'])
    qs = ''.join(f'<li>{E(q)}</li>' for q in data['questions'])
    summary_rows = ''.join(
        f'<tr><td><a href="#photo-{pid}">{pid}</a></td><td>{E(data["photos"][pid]["title"])}</td>'
        f'<td>{poses[pid]["x"]:.2f}, {poses[pid]["z"]:.2f}, h {poses[pid]["y"]:.2f}</td>'
        f'<td>{facing(poses[pid]["yaw"])} ({poses[pid]["yaw"]:.0f}&deg;)</td><td>{poses[pid]["pitch"]:.0f}&deg;</td>'
        f'<td>{poses[pid]["hfov"]:.0f}&deg;</td><td>{E(data["photos"][pid]["confidence"])}</td>'
        f'<td>{counts[pid]["FIXED"]} / {counts[pid]["SEMI"]} / {counts[pid]["OMIT"]}</td></tr>'
        for pid in sorted(data['photos']))

    page = f'''<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Room 310 photos</title>
<style>
:root {{ --bg:#f6f4ef; --fg:#1d1f21; --dim:#6b6f73; --card:#ffffff; --line:#dedad2; --accent:#7b1e23; }}
@media (prefers-color-scheme: dark) {{ :root:not([data-theme="light"]) {{ --bg:#17181a; --fg:#e8e6e1; --dim:#9a9ea3; --card:#202225; --line:#34373b; --accent:#e0787d; }} }}
:root[data-theme="dark"] {{ --bg:#17181a; --fg:#e8e6e1; --dim:#9a9ea3; --card:#202225; --line:#34373b; --accent:#e0787d; }}
* {{ box-sizing:border-box; }}
body {{ margin:0; background:var(--bg); color:var(--fg); font:15px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; }}
main {{ max-width:1280px; margin:0 auto; padding:24px 16px 80px; }}
h1 {{ font-size:26px; margin:0 0 4px; }} h2 {{ font-size:20px; margin:0 0 12px; display:flex; gap:10px; align-items:center; }}
h3 {{ font-size:16px; margin:0; }}
.dim {{ color:var(--dim); }} a {{ color:var(--accent); font-weight:600; }}
section {{ background:var(--card); border:1px solid var(--line); border-radius:12px; padding:18px; margin:18px 0; }}
.num {{ display:inline-grid; place-items:center; width:28px; height:28px; border-radius:50%; color:#fff; font-size:15px; }}
.grid {{ display:grid; gap:12px; }}
.grid.portrait {{ grid-template-columns:repeat(3, minmax(0, 1fr)); }}
.grid.landscape {{ grid-template-columns:repeat(2, minmax(0, 1fr)); }}
.grid.landscape .ov {{ grid-column:1 / -1; }}
@media (max-width:760px) {{ .grid.portrait, .grid.landscape {{ grid-template-columns:1fr; }} }}
figure {{ margin:0; }} figure img {{ width:100%; display:block; border-radius:8px; }}
figcaption {{ font-size:13px; color:var(--dim); margin-top:4px; }}
.stack {{ position:relative; width:100%; }} .stack img {{ position:absolute; inset:0; width:100%; height:100%; }}
.stack svg {{ position:absolute; inset:0; width:100%; height:100%; }}
.bx rect {{ fill:none; stroke-width:5; }} .bx .tag {{ stroke:none; }} .bx text {{ fill:#fff; font:bold 22px system-ui; }}
.bx.FIXED rect {{ stroke:{CLASS_COL['FIXED']}; }} .bx.FIXED .tag {{ fill:{CLASS_COL['FIXED']}; }}
.bx.SEMI rect {{ stroke:{CLASS_COL['SEMI']}; }} .bx.SEMI .tag {{ fill:{CLASS_COL['SEMI']}; }}
.bx.OMIT rect {{ stroke:{CLASS_COL['OMIT']}; stroke-dasharray:14 8; }} .bx.OMIT .tag {{ fill:{CLASS_COL['OMIT']}; }}
.nb rect {{ fill:none; stroke:#f0f; stroke-width:4; stroke-dasharray:6 6; }} .nb text {{ fill:#f0f; font:bold 24px system-ui; paint-order:stroke; stroke:#000; stroke-width:4px; }}
body:not(.show-boxes) .boxes {{ display:none; }} body:not(.show-nodes) .nodes {{ display:none; }}
body:not(.show-FIXED) .bx.FIXED, body:not(.show-SEMI) .bx.SEMI, body:not(.show-OMIT) .bx.OMIT {{ display:none; }}
body.blend-scan .b-room {{ display:none; }} body:not(.blend-scan) .b-scan {{ display:none; }}
.toolbar {{ position:sticky; top:0; z-index:5; background:var(--bg); border-bottom:1px solid var(--line); padding:10px 0; display:flex; flex-wrap:wrap; gap:8px 16px; font-size:14px; }}
.toolbar label {{ display:flex; gap:6px; align-items:center; cursor:pointer; }}
.meta {{ display:grid; grid-template-columns:minmax(0, 360px) minmax(0, 1fr); gap:16px; margin-top:12px; align-items:start; }}
@media (max-width:760px) {{ .meta {{ grid-template-columns:1fr; }} }}
table {{ border-collapse:collapse; width:100%; font-size:14px; }} th, td {{ text-align:left; padding:5px 8px; border-bottom:1px solid var(--line); vertical-align:top; }}
.pose th {{ width:130px; color:var(--dim); font-weight:500; }}
.inv code {{ font-size:12px; }} details summary {{ cursor:pointer; font-weight:600; padding:4px 0; }}
.scroll {{ overflow-x:auto; }}
.chip {{ font-size:12px; padding:1px 7px; border-radius:10px; color:#fff; }}
.chip.FIXED {{ background:{CLASS_COL['FIXED']}; }} .chip.SEMI {{ background:{CLASS_COL['SEMI']}; }} .chip.OMIT {{ background:{CLASS_COL['OMIT']}; }}
.plan {{ width:100%; height:auto; display:block; }}
.plan .room {{ fill:var(--bg); stroke:var(--fg); stroke-width:2; }} .plan .redwall {{ fill:#7b1e23; }}
.plan .n-desk {{ fill:#d9d6cf; stroke:#8a877f; }} .plan .n-chair {{ fill:#b3474c; fill-opacity:.45; stroke:#7b1e23; }}
.plan .n-mon {{ fill:#222; fill-opacity:.7; }} .plan .n-obj {{ fill:#9db4c0; fill-opacity:.55; stroke:#4b6a78; }}
.plan .n-part {{ fill:#f0c36d; fill-opacity:.4; stroke:#a87b18; }}
.plan .meas {{ fill:none; stroke:#e8590c; stroke-width:2.5; stroke-dasharray:6 4; }}
.plan .lbl {{ font:10px system-ui; text-anchor:middle; fill:var(--fg); }} .plan .cap {{ font:12px system-ui; text-anchor:middle; fill:var(--dim); }}
.plan .cam {{ font:bold 12px system-ui; text-anchor:middle; fill:#fff; }}
.legend {{ display:flex; flex-wrap:wrap; gap:6px 18px; font-size:13px; color:var(--dim); margin-top:8px; }}
.legend i {{ display:inline-block; width:14px; height:10px; margin-right:5px; vertical-align:middle; }}
ol.diffs {{ padding-left:0; list-style:none; display:grid; gap:12px; }} ol.diffs li {{ border-left:4px solid var(--accent); padding:4px 12px; }}
dl {{ display:grid; grid-template-columns:60px 1fr; gap:2px 10px; margin:6px 0 0; }} dt {{ color:var(--dim); }} dd {{ margin:0; }}
ul.plain li, ol.plain li {{ margin:4px 0; }}
</style></head>
<body class="show-boxes show-FIXED show-SEMI show-OMIT">
<main>
<h1>Room 310: office photos of {E(data['date'])}</h1>
<p class="dim">Six photos matched to the room frame (metres; x east from the red wall, z south from the window wall, y up).
Poses come from landmarks measured on the 2026-12-04 lidar scan, solved by least squares and checked by rendering the scan from each pose.
The model is the working-tree <code>public/room3d/habbo/room.glb</code> (snapshot <code>room-snapshot.glb</code>).</p>

<div class="toolbar">
  <label><input type="checkbox" data-cls="show-boxes" checked> Inventory boxes</label>
  <label><input type="checkbox" data-cls="show-FIXED" checked> FIXED</label>
  <label><input type="checkbox" data-cls="show-SEMI" checked> SEMI</label>
  <label><input type="checkbox" data-cls="show-OMIT" checked> OMIT</label>
  <label><input type="checkbox" data-cls="show-nodes"> Model node boxes (magenta)</label>
  <label><input type="checkbox" data-cls="blend-scan"> Blend with lidar scan instead of model</label>
</div>

<section id="summary"><h2>Poses at a glance</h2><div class="scroll"><table>
<thead><tr><th>Photo</th><th>Subject</th><th>x, z, height (m)</th><th>Facing</th><th>Pitch</th><th>HFOV</th><th>Confidence</th><th>FIXED / SEMI / OMIT</th></tr></thead>
<tbody>{summary_rows}</tbody></table></div></section>

<section id="plan"><h2>Floor plan with cameras</h2>{svg}
<div class="legend"><span><i style="background:#d9d6cf"></i>desk (model)</span><span><i style="background:#b3474c;opacity:.6"></i>chair (model)</span>
<span><i style="background:#9db4c0"></i>other model node</span><span><i style="background:#f0c36d"></i>wall part (whiteboard, coat rack, cupboards...)</span>
<span><i style="border:2px dashed #e8590c;height:8px"></i>measured from photos / scan</span><span>numbered dot + cone = camera and its horizontal view</span></div></section>

{''.join(sec)}

<section id="diffs"><h2>Differences, most visible in the app first</h2><ol class="diffs">{diffs}</ol></section>
<section id="gaps"><h2>Not covered by any photo</h2><ul class="plain">{unc}</ul>
<h2 style="margin-top:18px">Shot list for the owner</h2><ol class="plain">{shots}</ol></section>
<section id="questions"><h2>Questions to confirm</h2><ul class="plain">{qs}</ul></section>
<section id="method"><h2>Method</h2><ul class="plain">
<li>Landmarks per photo (points and lines with known 3D) are in <code>landmarks.json</code>; solved poses in <code>poses.json</code>; residuals in <code>pose-solve.log</code>.</li>
<li>Solver: <code>scripts/room3d/photos/pose.py</code> (numpy Levenberg-Marquardt, pinhole, no lens distortion). Renders: <code>scripts/room3d/photos/capture.mjs</code> (headless Thorium + Vite on port 5391) with <code>render.html</code>.</li>
<li>3D coordinates of photo features: picked on a world-position render of the scan (<code>pick.py</code>), or triangulated between photos 3 and 4 (<code>triangulate.py</code>), or a single-photo ray hit on a known plane (<code>rayplane.py</code>).</li>
<li>Object boxes are hand-placed on the photos (about &plusmn;20 px). Model node boxes are occlusion-aware (from a world-position render of room.glb).</li>
<li>Photo 2, 5 and 6 FOVs: 2 and 5 use the portrait FOV implied by photo 3 (48&deg;); photo 6 needed a wider lens (67&deg;); photo 4 solved at 69&deg; landscape.</li>
</ul></section>
</main>
<script>
for (const box of document.querySelectorAll('.toolbar input')) {{
  box.addEventListener('change', () => document.body.classList.toggle(box.dataset.cls, box.checked));
}}
</script>
</body></html>
'''
    open(os.path.join(outdir, 'report.html'), 'w').write(page)
    print('wrote report.html, report.json, floorplan.svg')


if __name__ == '__main__':
    main()
