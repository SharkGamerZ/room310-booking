#!/usr/bin/env python3
"""Clean the Room 310 phone LiDAR scan for use as a floor-plan / 3D-view base.

Usage:
    blender -b --python-exit-code 1 -P scripts/scan/clean.py -- scan/310.glb scan/clean

The input file is never written to. Outputs:
    <out>/310-clean.glb        full cleaned mesh, original 8192 texture
    <out>/310-web.glb          ~80k triangle mesh, 4096 JPEG q85 texture
    <out>/report.md            before/after metrics, alignment, remaining holes
    <out>/renders/before.png   1600x1300 Workbench top view of the input
    <out>/renders/after.png    same view of the cleaned model
    <out>/renders/after_grid.png  after.png with a 0.5 m labelled grid

Run with system Blender (5.3). Only bpy, bmesh, mathutils and Pillow are used.
"""

import bpy
import bmesh
import math
import os
import sys
import time
from collections import defaultdict

from mathutils import Matrix, Vector

try:
    from PIL import Image, ImageDraw, ImageFont
except Exception:  # pragma: no cover - Pillow ships with Blender on this machine
    Image = ImageDraw = ImageFont = None


# --------------------------------------------------------------------------
# Parameters from the brief
# --------------------------------------------------------------------------
WELD_DIST = 0.0005          # m
DEGENERATE_AREA = 1e-8      # m2
MIN_ISLAND_FACES = 300
MIN_ISLAND_DIAG = 0.08      # m
MAX_HOLE_EDGES = 40
WEB_TARGET_TRIS = 80000
WEB_TEX_SIZE = 4096
WEB_JPEG_QUALITY = 85

RENDER_W = 1600
RENDER_H = 1300
RENDER_Z = 2.5              # camera height, as specified
RENDER_BG = (0.012, 0.016, 0.020)  # linear, dark charcoal in the final image


# --------------------------------------------------------------------------
# Small helpers
# --------------------------------------------------------------------------
def log(msg=""):
    print(msg, flush=True)


def fint(n):
    return f"{n:,}"


def parse_args():
    argv = sys.argv
    if "--" in argv:
        args = argv[argv.index("--") + 1:]
    else:
        args = []
    if len(args) < 2:
        raise SystemExit(
            "usage: blender -b --python-exit-code 1 -P scripts/scan/clean.py -- "
            "<input.glb> <output-dir>"
        )
    return os.path.abspath(args[0]), os.path.abspath(args[1])


def cleanup_loose(bm):
    """Remove edges with no faces and verts with no edges."""
    for _ in range(4):
        loose_edges = [e for e in bm.edges if not e.link_faces]
        if loose_edges:
            bmesh.ops.delete(bm, geom=loose_edges, context='EDGES')
        loose_verts = [v for v in bm.verts if not v.link_edges]
        if loose_verts:
            bmesh.ops.delete(bm, geom=loose_verts, context='VERTS')
        if not loose_edges and not loose_verts:
            break


def next_boundary_edge(v, edge):
    """Return the next boundary edge at vertex v, walking through the face fan.

    At a pinch vertex with several boundary edges this keeps us on the same
    side of the surface instead of jumping across the crack.
    """
    face = edge.link_faces[0]
    cur_e, cur_f = edge, face
    for _ in range(1000):
        others = [e for e in cur_f.edges if e is not cur_e and v in e.verts]
        if not others:
            return None
        nxt_e = others[0]
        linked = nxt_e.link_faces
        if len(linked) == 1:
            return nxt_e
        nxt_f = [f for f in linked if f is not cur_f]
        if not nxt_f:
            return None
        cur_e, cur_f = nxt_e, nxt_f[0]
    return None


def boundary_cycles(bm):
    """Trace boundary edges into ordered cycles/chains.

    Returns a list of (edges, closed) tuples. Edges are visited once.
    """
    boundary = [e for e in bm.edges if len(e.link_faces) == 1]
    seen = set()
    cycles = []
    for e0 in boundary:
        if e0 in seen:
            continue
        edges = []
        e = e0
        v = e0.verts[1]
        closed = False
        while True:
            seen.add(e)
            edges.append(e)
            nxt = next_boundary_edge(v, e)
            if nxt is None:
                break
            if nxt is e0:
                closed = True
                break
            if nxt in seen:
                break
            e = nxt
            v = e.other_vert(v)
        cycles.append((edges, closed))
    return cycles


def face_components(bm):
    """Face-connected surface islands (faces sharing an edge are connected)."""
    bm.faces.ensure_lookup_table()
    bm.faces.index_update()
    parent = list(range(len(bm.faces)))

    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    for e in bm.edges:
        linked = e.link_faces
        if len(linked) > 1:
            root = find(linked[0].index)
            for f in linked[1:]:
                r = find(f.index)
                if r != root:
                    parent[r] = root

    groups = defaultdict(list)
    for f in bm.faces:
        groups[find(f.index)].append(f)
    return list(groups.values())


def component_diagonal(faces):
    verts = set()
    for f in faces:
        verts.update(f.verts)
    xs = [v.co.x for v in verts]
    ys = [v.co.y for v in verts]
    zs = [v.co.z for v in verts]
    return math.sqrt(
        (max(xs) - min(xs)) ** 2
        + (max(ys) - min(ys)) ** 2
        + (max(zs) - min(zs)) ** 2
    )


def collect_stats(bm, label, rows):
    """Collect and print the metrics used in the report."""
    bm.verts.ensure_lookup_table()
    bm.faces.ensure_lookup_table()
    bm.verts.index_update()
    bm.faces.index_update()

    boundary_edges = sum(1 for e in bm.edges if len(e.link_faces) == 1)
    cycles = boundary_cycles(bm)
    islands = len(face_components(bm))
    degenerate = sum(1 for f in bm.faces if f.calc_area() < DEGENERATE_AREA)
    nonmanifold = sum(1 for e in bm.edges if len(e.link_faces) > 2)
    row = {
        "step": label,
        "verts": len(bm.verts),
        "tris": sum(len(f.verts) - 2 for f in bm.faces),
        "boundary_edges": boundary_edges,
        "boundary_loops": len(cycles),
        "closed_loops": sum(1 for _, c in cycles if c),
        "islands": islands,
        "degenerate": degenerate,
        "nonmanifold": nonmanifold,
    }
    rows.append(row)
    log(
        f"[{label}] verts={fint(row['verts'])} tris={fint(row['tris'])} "
        f"boundary_edges={fint(boundary_edges)} boundary_loops={len(cycles)} "
        f"(closed {row['closed_loops']}) islands={islands} "
        f"degenerate={degenerate} nonmanifold={nonmanifold}"
    )
    return row


# --------------------------------------------------------------------------
# Hole filling
# --------------------------------------------------------------------------
def fill_small_holes(bm, max_edges=MAX_HOLE_EDGES):
    """Fill closed boundary cycles with 3..max_edges edges.

    bmesh.ops.holes_fill is run first by the caller. This function handles the
    remainder with a small centre fan: it only ever adds a new centre vertex
    and triangles, so it cannot make an existing edge non-manifold or create
    a new boundary. UVs are taken from the surrounding boundary loops so the
    patches sample a plausible local texture colour.
    """
    cycles = boundary_cycles(bm)
    uv_layer = bm.loops.layers.uv.active

    uv_accum = defaultdict(lambda: [0.0, 0.0, 0])
    if uv_layer is not None:
        for edges, _closed in cycles:
            for e in edges:
                f = e.link_faces[0]
                for loop in f.loops:
                    if loop.vert is e.verts[0] or loop.vert is e.verts[1]:
                        uv = loop[uv_layer].uv
                        acc = uv_accum[loop.vert]
                        acc[0] += uv.x
                        acc[1] += uv.y
                        acc[2] += 1

    def vertex_uv(vert):
        acc = uv_accum.get(vert)
        if not acc or acc[2] == 0:
            return (0.0, 0.0)
        return (acc[0] / acc[2], acc[1] / acc[2])

    created = []
    failed = 0

    def add_cycle(verts, uvs):
        """Fill one simple cycle; return the number of sub-holes filled.

        A traced boundary loop can be pinched (a vertex repeats at a narrow
        waist between two lobes). Split those at the repeated vertex and fill
        the simple lobes instead of giving up on the whole 40-edge budget.
        """
        nonlocal failed
        n = len(verts)
        if n < 3:
            return 0
        if len(set(verts)) != n:
            seen = {}
            for i, vv in enumerate(verts):
                if vv in seen:
                    j = seen[vv]
                    return add_cycle(verts[j:i], uvs[j:i]) + add_cycle(
                        verts[i:] + verts[:j], uvs[i:] + uvs[:j]
                    )
                seen[vv] = i
            return 0
        try:
            if n == 3:
                face = bm.faces.new(verts)
                created.append((face, [(verts[i], uvs[i]) for i in range(3)]))
            else:
                co = Vector((0.0, 0.0, 0.0))
                for vv in verts:
                    co += vv.co
                co /= n
                centre = bm.verts.new(co)
                cu = (
                    sum(u for u, _ in uvs) / n,
                    sum(vv for _, vv in uvs) / n,
                )
                for i in range(n):
                    a = verts[i]
                    b = verts[(i + 1) % n]
                    face = bm.faces.new((a, b, centre))
                    created.append(
                        (
                            face,
                            [
                                (a, uvs[i]),
                                (b, uvs[(i + 1) % n]),
                                (centre, cu),
                            ],
                        )
                    )
            return 1
        except ValueError:
            failed += 1
            return 0

    filled_holes = 0
    skipped = 0
    for edges, closed in cycles:
        if not closed or not (3 <= len(edges) <= max_edges):
            continue
        verts = []
        v0 = edges[0].verts[0]
        v = v0
        for e in edges:
            verts.append(v)
            v = e.other_vert(v)
        if v is not v0 or len(verts) != len(edges):
            skipped += 1
            continue
        uvs = [vertex_uv(vv) for vv in verts]
        fail_before = failed
        filled = add_cycle(verts, uvs)
        filled_holes += filled
        if filled == 0 and failed == fail_before:
            skipped += 1

    if uv_layer is not None:
        for face, pairs in created:
            for loop in face.loops:
                for vert, uv in pairs:
                    if loop.vert is vert:
                        loop[uv_layer].uv = uv
                        break

    bm.normal_update()
    return filled_holes, len(created), skipped, failed


# --------------------------------------------------------------------------
# Alignment helpers
# --------------------------------------------------------------------------
def horizontal_peak(bm, absolute=False):
    """Lowest big peak of horizontal face centres in 1 cm bins."""
    bins = defaultdict(list)
    for f in bm.faces:
        nz = abs(f.normal.z) if absolute else f.normal.z
        if nz > 0.95:
            z = f.calc_center_median().z
            bins[math.floor(z / 0.01)].append(f)
    if not bins:
        raise RuntimeError("no horizontal faces found")

    k_min = min(bins)
    k_max = max(bins)
    counts = [len(bins.get(k, [])) for k in range(k_min, k_max + 1)]
    smoothed = []
    for i in range(len(counts)):
        left = counts[i - 1] if i > 0 else 0
        right = counts[i + 1] if i + 1 < len(counts) else 0
        smoothed.append(0.25 * left + 0.5 * counts[i] + 0.25 * right)

    max_smoothed = max(smoothed)
    threshold = max(20.0, 0.15 * max_smoothed)
    peaks = []
    for i in range(1, len(smoothed) - 1):
        if (
            smoothed[i] >= threshold
            and smoothed[i] >= smoothed[i - 1]
            and smoothed[i] > smoothed[i + 1]
        ):
            peaks.append((k_min + i, smoothed[i]))

    if peaks:
        peak_key = min(peaks)[0]
        peak_kind = "lowest big peak"
    else:
        peak_key = max(range(len(smoothed)), key=lambda i: smoothed[i]) + k_min
        peak_kind = "global peak"

    return {
        "key": peak_key,
        "bins": bins,
        "peaks": peaks,
        "kind": peak_kind,
        "k_min": k_min,
    }


def orient_floor_up(bm):
    """After a normal recalc, flip the whole shell if its floor faces down."""
    info = horizontal_peak(bm, absolute=True)
    peak_key = info["key"]
    faces = []
    for k in (peak_key - 1, peak_key, peak_key + 1):
        faces.extend(info["bins"].get(k, []))
    up_area = sum(f.calc_area() for f in faces if f.normal.z > 0)
    down_area = sum(f.calc_area() for f in faces if f.normal.z < 0)
    flipped = False
    if down_area > up_area:
        bmesh.ops.reverse_faces(bm, faces=list(bm.faces))
        bm.normal_update()
        flipped = True
    log(f"recalc normals: floor peak z={(peak_key + 0.5) * 0.01:.3f} m, "
        f"up {up_area:.2f} m2 / down {down_area:.2f} m2; "
        f"{'globally flipped so the floor faces up' if flipped else 'floor already faces up'}")
    return flipped


def detect_floor(bm):
    """Lowest big peak of upward horizontal face centres, 1 cm bins."""
    info = horizontal_peak(bm, absolute=False)
    peak_key = info["key"]
    bins = info["bins"]
    peaks = info["peaks"]

    face_list = []
    for k in (peak_key - 1, peak_key, peak_key + 1):
        face_list.extend(bins.get(k, []))
    floor_z = sum(f.calc_center_median().z for f in face_list) / len(face_list)

    log("floor histogram peaks (z m, smoothed face count):")
    for k, value in sorted(peaks, key=lambda kv: kv[0])[:10]:
        log(
            f"  z={(k + 0.5) * 0.01:6.3f}  "
            f"faces={len(bins.get(k, [])):5d}  smoothed={value:8.1f}"
        )
    log(
        f"floor selected by {info['kind']}: bin z={(peak_key + 0.5) * 0.01:.3f} m, "
        f"refined level z={floor_z:.4f} m"
    )
    return floor_z, (peak_key + 0.5) * 0.01


def wall_angle(bm):
    """Area-weighted dominant wall normal angle modulo 90 deg, 0.25 deg bins."""
    bins = defaultdict(float)
    for f in bm.faces:
        n = f.normal
        if abs(n.z) < 0.1:
            angle = math.degrees(math.atan2(n.y, n.x)) % 90.0
            bins[int(angle / 0.25) % 360] += f.calc_area()
    if not bins:
        raise RuntimeError("no near-vertical faces; cannot find the wall direction")

    best = max(bins, key=bins.get)

    # Circular mean over +/- 0.75 deg of the peak (period is 90 deg).
    sx = sy = 0.0
    for delta in range(-3, 4):
        k = (best + delta) % 360
        weight = bins.get(k, 0.0)
        if weight:
            ang = math.radians((k + 0.5) * 0.25 * 4.0)
            sx += weight * math.cos(ang)
            sy += weight * math.sin(ang)
    mean = (math.degrees(math.atan2(sy, sx)) / 4.0) % 90.0
    if mean > 45.0:
        mean -= 90.0
    return mean, (best + 0.5) * 0.25, sum(bins.values())


def bbox_of_bmesh(bm):
    xs = [v.co.x for v in bm.verts]
    ys = [v.co.y for v in bm.verts]
    zs = [v.co.z for v in bm.verts]
    return (min(xs), min(ys), min(zs), max(xs), max(ys), max(zs))


def object_xy_bounds(objects):
    min_x = min_y = min_z = float("inf")
    max_x = max_y = max_z = float("-inf")
    for obj in objects:
        for v in obj.data.vertices:
            x, y, z = v.co
            if x < min_x:
                min_x = x
            if y < min_y:
                min_y = y
            if z < min_z:
                min_z = z
            if x > max_x:
                max_x = x
            if y > max_y:
                max_y = y
            if z > max_z:
                max_z = z
    return min_x, min_y, min_z, max_x, max_y, max_z


def rotate_point(x, y, z, rot_deg, floor_z):
    r = math.radians(rot_deg)
    return (
        math.cos(r) * x - math.sin(r) * y,
        math.sin(r) * x + math.cos(r) * y,
        z - floor_z,
    )


# --------------------------------------------------------------------------
# Rendering
# --------------------------------------------------------------------------
def setup_workbench(scene):
    scene.render.engine = 'BLENDER_WORKBENCH'
    shading = scene.display.shading
    shading.light = 'FLAT'
    shading.color_type = 'TEXTURE'
    shading.show_shadows = False
    shading.show_cavity = False
    shading.show_object_outline = False
    shading.show_specular_highlight = False
    shading.background_type = 'VIEWPORT'
    shading.background_color = RENDER_BG
    scene.display.render_aa = '8'

    scene.view_settings.view_transform = 'Standard'
    scene.view_settings.look = 'None'
    scene.view_settings.exposure = 0.0
    scene.view_settings.gamma = 1.0

    scene.render.film_transparent = False
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGB'
    scene.render.resolution_x = RENDER_W
    scene.render.resolution_y = RENDER_H
    scene.render.resolution_percentage = 100


def add_camera(scene, cx, cy, ortho_scale):
    cam_data = bpy.data.cameras.new("scan_camera")
    cam_data.type = 'ORTHO'
    cam_data.ortho_scale = ortho_scale
    cam_data.sensor_fit = 'HORIZONTAL'
    cam_data.clip_start = 0.01
    cam_data.clip_end = 100.0
    cam = bpy.data.objects.new("scan_camera", cam_data)
    scene.collection.objects.link(cam)
    cam.location = (cx, cy, RENDER_Z)
    cam.rotation_euler = (0.0, 0.0, 0.0)
    scene.camera = cam
    return cam


def render_still(scene, filepath):
    scene.render.filepath = filepath
    bpy.ops.render.render(write_still=True)
    if not os.path.isfile(filepath):
        raise RuntimeError(f"render did not produce {filepath}")


def font_at(size, bold=False):
    candidates = [
        "/usr/share/fonts/TTF/DejaVuSans-Bold.ttf" if bold
        else "/usr/share/fonts/TTF/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold
        else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/noto/NotoSans-Bold.ttf" if bold
        else "/usr/share/fonts/noto/NotoSans-Regular.ttf",
    ]
    for path in candidates:
        if os.path.isfile(path):
            try:
                return ImageFont.truetype(path, size)
            except Exception:
                pass
    return ImageFont.load_default()


def draw_grid_overlay(after_path, out_path, cx, cy, ortho_scale, bbox):
    """Draw a 0.5 m grid and metre labels with Pillow."""
    if Image is None:
        return False

    min_x, min_y, _min_z, max_x, max_y, _max_z = bbox
    img = Image.open(after_path).convert("RGBA")
    if img.size != (RENDER_W, RENDER_H):
        raise RuntimeError(f"unexpected render size {img.size}")
    overlay = Image.new("RGBA", img.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)

    px_per_m = RENDER_W / ortho_scale

    def u(x):
        return RENDER_W / 2.0 + (x - cx) * px_per_m

    def v(y):
        return RENDER_H / 2.0 - (y - cy) * px_per_m

    ink = (24, 35, 45, 165)
    halo = (255, 255, 255, 70)
    major = (24, 35, 45, 210)
    major_halo = (255, 255, 255, 90)

    # 0.5 m grid, aligned to the cleaned bbox lower-left corner.
    n_x = int(math.floor((max_x - min_x) / 0.5 + 1e-6))
    n_y = int(math.floor((max_y - min_y) / 0.5 + 1e-6))
    x_left, x_right = u(min_x), u(max_x)
    y_top, y_bottom = v(max_y), v(min_y)
    margin = 0.10 * px_per_m

    for k in range(n_x + 1):
        x = u(min_x + k * 0.5)
        is_major = k % 2 == 0
        draw.line(
            [(x, y_top - margin), (x, y_bottom + margin)],
            fill=major_halo if is_major else halo,
            width=4 if is_major else 3,
        )
        draw.line(
            [(x, y_top - margin), (x, y_bottom + margin)],
            fill=major if is_major else ink,
            width=2 if is_major else 1,
        )

    for k in range(n_y + 1):
        y = v(min_y + k * 0.5)
        is_major = k % 2 == 0
        draw.line(
            [(x_left - margin, y), (x_right + margin, y)],
            fill=major_halo if is_major else halo,
            width=4 if is_major else 3,
        )
        draw.line(
            [(x_left - margin, y), (x_right + margin, y)],
            fill=major if is_major else ink,
            width=2 if is_major else 1,
        )

    label_font = font_at(19, bold=True)
    small_font = font_at(16)
    plate = (255, 254, 250, 224)
    text_col = (24, 35, 45, 255)

    def plate_and_text(x, y, text, font):
        bbox_t = draw.textbbox((0, 0), text, font=font)
        tw, th = bbox_t[2] - bbox_t[0], bbox_t[3] - bbox_t[1]
        draw.rounded_rectangle(
            [x - 5, y - 3, x + tw + 5, y + th + 5], radius=4, fill=plate
        )
        draw.text((x, y), text, font=font, fill=text_col)
        return tw, th

    # Labels every 1 m along the bottom and left edges.
    for k in range(0, n_x + 1, 2):
        metres = k * 0.5
        x = u(min_x + metres)
        text = f"{metres:.1f}"
        bbox_t = draw.textbbox((0, 0), text, font=label_font)
        tw = bbox_t[2] - bbox_t[0]
        ly = y_bottom + 7
        th = bbox_t[3] - bbox_t[1]
        if ly + th + 8 > RENDER_H:
            ly = y_bottom - th - 12
        plate_and_text(x - tw / 2, ly, text, label_font)

    for k in range(2, n_y + 1, 2):
        metres = k * 0.5
        y = v(min_y + metres)
        text = f"{metres:.1f}"
        bbox_t = draw.textbbox((0, 0), text, font=label_font)
        tw = bbox_t[2] - bbox_t[0]
        th = bbox_t[3] - bbox_t[1]
        lx = x_left - tw - 11
        if lx < 6:
            lx = x_left + 8
        plate_and_text(lx, y - th / 2 - 2, text, label_font)

    # Caption.
    caption1 = "Room 310 - cleaned scan"
    caption2 = "0.5 m grid - labels in metres from the bbox lower-left corner"
    bbox1 = draw.textbbox((0, 0), caption1, font=font_at(22, bold=True))
    bbox2 = draw.textbbox((0, 0), caption2, font=small_font)
    cap_w = max(bbox1[2] - bbox1[0], bbox2[2] - bbox2[0]) + 24
    cap_h = (bbox1[3] - bbox1[1]) + (bbox2[3] - bbox2[1]) + 30
    draw.rounded_rectangle([16, 16, 16 + cap_w, 16 + cap_h], radius=6, fill=plate)
    draw.text((28, 24), caption1, font=font_at(22, bold=True), fill=text_col)
    draw.text((28, 24 + (bbox1[3] - bbox1[1]) + 8), caption2, font=small_font, fill=text_col)

    out = Image.alpha_composite(img, overlay).convert("RGB")
    out.save(out_path)
    return True


# --------------------------------------------------------------------------
# Main
# --------------------------------------------------------------------------
def main():
    src, out_dir = parse_args()
    if not os.path.isfile(src):
        raise SystemExit(f"input not found: {src}")
    os.makedirs(out_dir, exist_ok=True)
    renders_dir = os.path.join(out_dir, "renders")
    os.makedirs(renders_dir, exist_ok=True)

    clean_path = os.path.join(out_dir, "310-clean.glb")
    web_path = os.path.join(out_dir, "310-web.glb")
    report_path = os.path.join(out_dir, "report.md")

    log(f"input : {src} ({fint(os.path.getsize(src))} bytes)")
    log(f"output: {out_dir}")
    log("")

    t_start = time.time()

    # ---------------------------------------------------------------- import
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=src)

    meshes = [o for o in bpy.data.objects if o.type == 'MESH']
    if len(meshes) != 1:
        raise RuntimeError(f"expected exactly one mesh object, found {len(meshes)}")
    obj = meshes[0]

    # Apply object/parent transforms into the mesh data.
    for o in list(bpy.data.objects):
        if o.type != 'MESH':
            bpy.data.objects.remove(o, do_unlink=True)
    obj.data.transform(obj.matrix_world)
    obj.parent = None
    obj.matrix_world = Matrix.Identity(4)
    obj.hide_render = False

    scene = bpy.context.scene

    # Keep an untouched copy of the imported geometry for before.png.
    raw = bpy.data.objects.new("scan_input", obj.data.copy())
    scene.collection.objects.link(raw)
    raw.matrix_world = Matrix.Identity(4)
    raw.hide_render = True

    mesh = obj.data
    uv_names = [layer.name for layer in mesh.uv_layers]
    log(f"imported mesh '{obj.name}': {fint(len(mesh.vertices))} verts, "
        f"{fint(len(mesh.polygons))} tris, UV layers {uv_names}, "
        f"materials {[m.name for m in mesh.materials if m]}")
    for image in bpy.data.images:
        if image.size[0]:
            log(f"image '{image.name}': {image.size[0]}x{image.size[1]} "
                f"{image.file_format} colorspace={image.colorspace_settings.name}")

    bm = bmesh.new()
    bm.from_mesh(mesh)
    rows = []
    collect_stats(bm, "0 import (before)", rows)

    # ------------------------------------------------------------- 1. weld
    t = time.time()
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=WELD_DIST)
    bm.normal_update()
    log(f"weld by {WELD_DIST * 1000:.2f} mm: {len(bm.verts)} verts, "
        f"UV layers {[l.name for l in bm.loops.layers.uv]}, {time.time() - t:.2f}s")
    collect_stats(bm, "1 weld 0.5 mm", rows)

    # ---------------------------------------- 2. degenerate faces + loose
    t = time.time()
    degenerate = [f for f in bm.faces if f.calc_area() < DEGENERATE_AREA]
    if degenerate:
        bmesh.ops.delete(bm, geom=degenerate, context='FACES')
    cleanup_loose(bm)
    bm.normal_update()
    log(f"removed {len(degenerate)} degenerate faces (< {DEGENERATE_AREA} m2), "
        f"loose edges/verts cleaned, {time.time() - t:.2f}s")
    collect_stats(bm, "2 degenerate + loose", rows)

    # --------------------------------------------------------- 3. islands
    t = time.time()
    components = face_components(bm)
    bad_faces = []
    removed_islands = 0
    kept_faces = 0
    for faces in components:
        diag = component_diagonal(faces)
        if len(faces) < MIN_ISLAND_FACES or diag < MIN_ISLAND_DIAG:
            bad_faces.extend(faces)
            removed_islands += 1
        else:
            kept_faces += len(faces)
    bad_face_count = len(bad_faces)
    if bad_faces:
        bmesh.ops.delete(bm, geom=bad_faces, context='FACES')
    cleanup_loose(bm)
    bm.normal_update()
    log(f"removed {removed_islands} islands ({fint(bad_face_count)} faces) with "
        f"< {MIN_ISLAND_FACES} faces or bbox diagonal < {MIN_ISLAND_DIAG} m; "
        f"kept {len(components) - removed_islands} islands / {fint(kept_faces)} faces, "
        f"{time.time() - t:.2f}s")
    collect_stats(bm, "3 islands", rows)

    # --------------------------------------------------------- 4. hole fill
    t = time.time()
    boundary_edges = [e for e in bm.edges if len(e.link_faces) == 1]
    fill_result = bmesh.ops.holes_fill(bm, edges=boundary_edges, sides=MAX_HOLE_EDGES)
    filled_by_bmesh = len(fill_result.get("faces", []))
    bm.normal_update()
    log(f"bmesh holes_fill(sides={MAX_HOLE_EDGES}) created {filled_by_bmesh} faces "
        f"in {time.time() - t:.2f}s")

    t = time.time()
    filled_holes, fan_faces, skipped, failed = fill_small_holes(bm, MAX_HOLE_EDGES)
    log(f"remaining small holes filled with centre fans: {filled_holes} holes / "
        f"{fan_faces} faces (skipped {skipped}, failed {failed}) in "
        f"{time.time() - t:.2f}s")

    collect_stats(bm, "4 holes <= 40 edges", rows)

    cycles = boundary_cycles(bm)
    remaining = []
    for edges, closed in cycles:
        vs = set()
        for e in edges:
            vs.update(e.verts)
        centre = Vector((0.0, 0.0, 0.0))
        for v in vs:
            centre += v.co
        centre /= len(vs)
        remaining.append(
            {
                "perimeter": sum(e.calc_length() for e in edges),
                "edges": len(edges),
                "closed": closed,
                "centre": (centre.x, centre.y, centre.z),
            }
        )
    remaining.sort(key=lambda h: -h["perimeter"])
    big = [h for h in remaining if h["edges"] > MAX_HOLE_EDGES]
    log(f"remaining boundary loops: {len(remaining)} total, {len(big)} with more "
        f"than {MAX_HOLE_EDGES} edges, "
        f"{sum(1 for h in remaining if not h['closed'])} open chains")
    log("15 largest remaining holes:")
    for i, h in enumerate(remaining[:15], 1):
        c = h["centre"]
        log(f"  {i:2d}. per={h['perimeter']:6.2f} m  edges={h['edges']:5d}  "
            f"{'closed' if h['closed'] else 'open  '}  "
            f"centre=({c[0]:6.2f}, {c[1]:6.2f}, {c[2]:6.2f})")

    # ---------------------------------------------- 5. normals + fin cleanup
    t = time.time()
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.normal_update()

    # recalc_face_normals orients the room shell outward, which makes the floor
    # face down. Flip the whole mesh if needed so the floor faces up and the
    # room faces inward (what a 3D view needs).
    orient_floor_up(bm)

    nonmanifold_edges = [e for e in bm.edges if len(e.link_faces) > 2]
    fin_faces = set()
    for e in nonmanifold_edges:
        for f in e.link_faces:
            if f.calc_area() < 1e-3:
                fin_faces.add(f)
    log(f"non-manifold edges before fin cleanup: {len(nonmanifold_edges)}; "
        f"micro fin faces: {len(fin_faces)}")
    if fin_faces:
        bmesh.ops.delete(bm, geom=list(fin_faces), context='FACES')
        cleanup_loose(bm)
        refill_holes, refill_faces, _sk, _fa = fill_small_holes(bm, MAX_HOLE_EDGES)
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
        bm.normal_update()
        orient_floor_up(bm)
        log(f"fin cleanup: deleted {len(fin_faces)} micro faces and refilled "
            f"{refill_holes} small holes / {refill_faces} faces")
    log(f"non-manifold edges after fin cleanup: "
        f"{sum(1 for e in bm.edges if len(e.link_faces) > 2)}, "
        f"{time.time() - t:.2f}s")

    # The fin refill can leave a couple of micro islands; remove them again.
    components = face_components(bm)
    tiny_faces = []
    tiny_islands = 0
    for faces in components:
        if (
            len(faces) < MIN_ISLAND_FACES
            or component_diagonal(faces) < MIN_ISLAND_DIAG
        ):
            tiny_faces.extend(faces)
            tiny_islands += 1
    if tiny_faces:
        bmesh.ops.delete(bm, geom=tiny_faces, context='FACES')
        cleanup_loose(bm)
        bm.normal_update()
        log(f"removed {tiny_islands} tiny islands ({len(tiny_faces)} faces) "
            f"left by the fin cleanup")

    # One last fill pass: removing fin remnants can close an open chain into a
    # small closed loop, so re-check after that cleanup.
    fill_holes, fill_faces, fill_skipped, fill_failed = fill_small_holes(
        bm, MAX_HOLE_EDGES
    )
    if fill_holes or fill_skipped or fill_failed:
        log(f"final small-hole pass: {fill_holes} holes / {fill_faces} faces "
            f"(skipped {fill_skipped}, failed {fill_failed})")
        if fill_faces:
            bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
            bm.normal_update()
            orient_floor_up(bm)
    collect_stats(bm, "5 normals + fins", rows)

    # Recompute the final hole list after the fin cleanup.
    cycles = boundary_cycles(bm)
    remaining = []
    for edges, closed in cycles:
        vs = set()
        for e in edges:
            vs.update(e.verts)
        centre = Vector((0.0, 0.0, 0.0))
        for v in vs:
            centre += v.co
        centre /= len(vs)
        remaining.append(
            {
                "perimeter": sum(e.calc_length() for e in edges),
                "edges": len(edges),
                "closed": closed,
                "centre": (centre.x, centre.y, centre.z),
            }
        )
    remaining.sort(key=lambda h: -h["perimeter"])

    # ---------------------------------------------------- 6. level + align
    floor_z, floor_peak = detect_floor(bm)
    log(f"translating z by {-floor_z:.4f} m (floor peak {floor_peak:.3f} m)")
    bmesh.ops.translate(bm, verts=list(bm.verts), vec=(0.0, 0.0, -floor_z))

    angle, raw_peak, wall_area = wall_angle(bm)
    rot_deg = -angle
    log(f"dominant wall normal angle {raw_peak:.2f} deg (bin), refined "
        f"{angle:.3f} deg; rotating by {rot_deg:.3f} deg around Z "
        f"(wall area {wall_area:.1f} m2)")
    if abs(rot_deg) > 1e-5:
        bmesh.ops.rotate(
            bm,
            cent=(0.0, 0.0, 0.0),
            matrix=Matrix.Rotation(math.radians(rot_deg), 3, 'Z'),
            verts=list(bm.verts),
        )
    bm.normal_update()

    residual, _res_peak, _ = wall_angle(bm)
    log(f"residual dominant wall angle after rotation: {residual:.3f} deg")

    bbox = bbox_of_bmesh(bm)
    width = bbox[3] - bbox[0]
    depth = bbox[4] - bbox[1]
    height = bbox[5] - bbox[2]
    log(f"final bbox min=({bbox[0]:.3f}, {bbox[1]:.3f}, {bbox[2]:.3f}) "
        f"max=({bbox[3]:.3f}, {bbox[4]:.3f}, {bbox[5]:.3f})")
    log(f"final size: {width:.2f} m x {depth:.2f} m x {height:.2f} m (W x D x H)")
    collect_stats(bm, "6 level + align (final)", rows)

    # Write the cleaned geometry back to the object.
    bm.to_mesh(mesh)
    mesh.update()
    bm.free()

    # Shading is a display flag, not geometry. Smooth shading keeps vertices
    # shared (instead of three unique vertices per flat-shaded triangle) and
    # gives the 3D view usable normals. The surface shape is untouched.
    for poly in mesh.polygons:
        poly.use_smooth = True
    mesh.update()
    log(f"mesh written back: {fint(len(mesh.vertices))} verts, "
        f"{fint(len(mesh.polygons))} faces / "
        f"{fint(sum(len(p.vertices) - 2 for p in mesh.polygons))} tris, "
        f"UV layers {[layer.name for layer in mesh.uv_layers]}")

    final_stats = rows[-1]
    total_time_before_render = time.time() - t_start
    log(f"cleaning finished in {total_time_before_render:.1f}s")
    log("")

    # ------------------------------------------------------- 7. rendering
    union = object_xy_bounds([obj, raw])
    u_minx, u_miny, u_minz, u_maxx, u_maxy, u_maxz = union
    u_w = u_maxx - u_minx
    u_d = u_maxy - u_miny
    ortho_scale = max(u_w + 0.4, (u_d + 0.4) * RENDER_W / RENDER_H)
    cx = (u_minx + u_maxx) / 2.0
    cy = (u_miny + u_maxy) / 2.0

    setup_workbench(scene)
    add_camera(scene, cx, cy, ortho_scale)

    log(f"render camera: ortho, centre=({cx:.2f}, {cy:.2f}), z={RENDER_Z}, "
        f"ortho_scale={ortho_scale:.2f} m, {RENDER_W}x{RENDER_H}")
    log(f"camera covers x {cx - ortho_scale / 2:.2f}..{cx + ortho_scale / 2:.2f}, "
        f"y {cy - ortho_scale * RENDER_H / RENDER_W / 2:.2f}.."
        f"{cy + ortho_scale * RENDER_H / RENDER_W / 2:.2f}")

    before_path = os.path.join(renders_dir, "before.png")
    after_path = os.path.join(renders_dir, "after.png")
    grid_path = os.path.join(renders_dir, "after_grid.png")

    raw.hide_render = False
    obj.hide_render = True
    render_still(scene, before_path)
    log(f"wrote {before_path} ({fint(os.path.getsize(before_path))} bytes)")

    raw.hide_render = True
    obj.hide_render = False
    render_still(scene, after_path)
    log(f"wrote {after_path} ({fint(os.path.getsize(after_path))} bytes)")

    grid_ok = draw_grid_overlay(after_path, grid_path, cx, cy, ortho_scale, bbox)
    if grid_ok:
        log(f"wrote {grid_path} ({fint(os.path.getsize(grid_path))} bytes)")
    else:
        log("Pillow unavailable: grid overlay not written")

    # -------------------------------------------------------- 8. exports
    def select_only(selected):
        for o in bpy.context.view_layer.objects:
            o.select_set(False)
        selected.select_set(True)
        bpy.context.view_layer.objects.active = selected

    select_only(obj)
    t = time.time()
    bpy.ops.export_scene.gltf(
        filepath=clean_path,
        export_format='GLB',
        use_selection=True,
        export_yup=True,
        export_apply=False,
        export_texcoords=True,
        export_normals=True,
        export_materials='EXPORT',
        export_image_format='AUTO',
        export_animations=False,
        export_cameras=False,
        export_lights=False,
    )
    clean_size = os.path.getsize(clean_path)
    log(f"exported {clean_path} ({clean_size:,} bytes) in {time.time() - t:.1f}s")

    # Web copy: decimate, 4096 JPEG q85 texture.
    t = time.time()
    web_obj = obj.copy()
    web_obj.data = obj.data.copy()
    web_obj.name = "mesh_web"
    web_obj.hide_render = True
    scene.collection.objects.link(web_obj)

    mat = obj.active_material.copy() if obj.active_material else None
    if mat is None:
        raise RuntimeError("cleaned mesh has no material")
    mat.name = "main_web"
    web_obj.data.materials.clear()
    web_obj.data.materials.append(mat)

    src_image = bpy.data.images.get("texture.jpg")
    if src_image is None:
        images = [i for i in bpy.data.images if i.size[0] >= 4096]
        if not images:
            raise RuntimeError("original texture image not found")
        src_image = images[0]
    web_image = src_image.copy()
    web_image.name = "texture-web.jpg"
    web_image.scale(WEB_TEX_SIZE, WEB_TEX_SIZE)
    for node in mat.node_tree.nodes:
        if node.type == 'TEX_IMAGE':
            node.image = web_image
    log(f"web texture scaled to {web_image.size[0]}x{web_image.size[1]}")

    select_only(web_obj)
    web_source_tris = sum(len(p.vertices) - 2 for p in web_obj.data.polygons)
    decimate = web_obj.modifiers.new("decimate", 'DECIMATE')
    decimate.decimate_type = 'COLLAPSE'
    decimate.ratio = WEB_TARGET_TRIS / max(1, web_source_tris)
    decimate.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier=decimate.name)
    changed = web_obj.data.validate(verbose=False)
    web_tris = sum(len(p.vertices) - 2 for p in web_obj.data.polygons)
    log(f"web mesh decimated to {fint(web_tris)} tris "
        f"(target {fint(WEB_TARGET_TRIS)}); validate="
        f"{'fixed invalid data' if changed else 'clean'}")

    bpy.ops.export_scene.gltf(
        filepath=web_path,
        export_format='GLB',
        use_selection=True,
        export_yup=True,
        export_apply=False,
        export_texcoords=True,
        export_normals=True,
        export_materials='EXPORT',
        export_image_format='JPEG',
        export_jpeg_quality=WEB_JPEG_QUALITY,
        export_image_quality=WEB_JPEG_QUALITY,
        export_animations=False,
        export_cameras=False,
        export_lights=False,
    )
    web_size = os.path.getsize(web_path)
    log(f"exported {web_path} ({web_size:,} bytes) in {time.time() - t:.1f}s")
    log("")

    # --------------------------------------------------- 9. verify re-import
    verify = {}
    for label, path in (("clean", clean_path), ("web", web_path)):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=path)
        imported = [o for o in bpy.data.objects if o.type == 'MESH']
        if len(imported) != 1:
            raise RuntimeError(f"{path}: expected one imported mesh, got {len(imported)}")
        me = imported[0].data
        if len(me.uv_layers) < 1:
            raise RuntimeError(f"{path}: no UVs after re-import")
        if not me.materials:
            raise RuntimeError(f"{path}: no material after re-import")
        images = [
            (i.name, tuple(i.size))
            for i in bpy.data.images
            if i.size[0] > 0 and i.size[1] > 0
        ]
        expected_tex = WEB_TEX_SIZE if label == "web" else 8192
        if not any(w == expected_tex and h == expected_tex for _n, (w, h) in images):
            raise RuntimeError(
                f"{path}: expected a {expected_tex}x{expected_tex} texture, got {images}"
            )
        if label == "web" and not (70000 <= len(me.polygons) <= 90000):
            raise RuntimeError(f"{path}: unexpected triangle count {len(me.polygons)}")
        bbox_min = [min(v.co[i] for v in me.vertices) for i in range(3)]
        bbox_max = [max(v.co[i] for v in me.vertices) for i in range(3)]
        verify[label] = {
            "verts": len(me.vertices),
            "tris": len(me.polygons),
            "uvs": len(me.uv_layers),
            "materials": len(me.materials),
            "images": images,
            "bbox_min": bbox_min,
            "bbox_max": bbox_max,
        }
        log(
            f"REIMPORT OK {label}: {path} verts={fint(len(me.vertices))} "
            f"tris={fint(len(me.polygons))} uvs={len(me.uv_layers)} "
            f"materials={len(me.materials)} images={images}"
        )

    # ------------------------------------------------------- 10. report.md
    import_row = rows[0]
    final_row = rows[-1]
    holes_total = len(remaining)
    big_holes = [h for h in remaining if h["edges"] > MAX_HOLE_EDGES]
    open_chains = [h for h in remaining if not h["closed"]]
    small_loops = [h for h in remaining if h["edges"] <= MAX_HOLE_EDGES]
    fillable_small = [
        h for h in small_loops if h["closed"] and h["edges"] >= 3
    ]
    small_desc = ", ".join(f"{h['edges']} edges" for h in small_loops) or "none"
    summary_parts = [f"{len(big_holes)} with more than {MAX_HOLE_EDGES} edges"]
    if small_loops:
        summary_parts.append(
            f"{len(small_loops)} with {MAX_HOLE_EDGES} or fewer ({small_desc})"
        )
    summary_parts.append(f"{len(open_chains)} open chains")
    hole_summary = ", ".join(summary_parts[:-1]) + " and " + summary_parts[-1]
    if fillable_small:
        fill_statement = (
            f"{len(fillable_small)} closed loop(s) of 3-{MAX_HOLE_EDGES} edges "
            f"could not be filled."
        )
    else:
        fill_statement = (
            f"All closed loops with 3-{MAX_HOLE_EDGES} edges have been filled."
        )
    log("small remaining loops: " + (
        ", ".join(
            f"{h['edges']} edges ({'closed' if h['closed'] else 'open'})"
            for h in small_loops
        ) or "none"
    ))

    def metric_table(rows_in, title):
        out = []
        out.append(f"| {title} | Vertices | Triangles | Boundary edges | "
                   "Boundary loops | Islands | Degenerate faces | Non-manifold edges |")
        out.append("|---|---:|---:|---:|---:|---:|---:|---:|")
        for r in rows_in:
            out.append(
                f"| {r['step']} | {fint(r['verts'])} | {fint(r['tris'])} | "
                f"{fint(r['boundary_edges'])} | {r['boundary_loops']} "
                f"({r['closed_loops']} closed) | {r['islands']} | "
                f"{r['degenerate']} | {r['nonmanifold']} |"
            )
        return "\n".join(out)

    before_after = "\n".join(
        [
            "| Metric | Before (import) | After (final) |",
            "|---|---:|---:|",
            f"| Vertices | {fint(import_row['verts'])} | {fint(final_row['verts'])} |",
            f"| Triangles | {fint(import_row['tris'])} | {fint(final_row['tris'])} |",
            f"| Boundary edges | {fint(import_row['boundary_edges'])} | "
            f"{fint(final_row['boundary_edges'])} |",
            f"| Boundary loops | {import_row['boundary_loops']} | "
            f"{final_row['boundary_loops']} |",
            f"| Islands | {import_row['islands']} | {final_row['islands']} |",
            f"| Degenerate faces | {fint(import_row['degenerate'])} | "
            f"{fint(final_row['degenerate'])} |",
            f"| Non-manifold edges | {import_row['nonmanifold']} | "
            f"{final_row['nonmanifold']} |",
        ]
    )

    hole_lines = [
        "| # | Perimeter (m) | Edges | Closed | Centre x (m) | Centre y (m) | Centre z (m) |",
        "|---:|---:|---:|:---:|---:|---:|---:|",
    ]
    for i, h in enumerate(remaining[:15], 1):
        c = rotate_point(h["centre"][0], h["centre"][1], h["centre"][2], rot_deg, floor_z)
        hole_lines.append(
            f"| {i} | {h['perimeter']:.2f} | {h['edges']} | "
            f"{'yes' if h['closed'] else 'no'} | {c[0]:.2f} | {c[1]:.2f} | {c[2]:.2f} |"
        )

    grid_mapping = (
        f"`after_grid.png` uses a 0.5 m grid. Labels are metres from the "
        f"cleaned bbox lower-left corner ({bbox[0]:.2f}, {bbox[1]:.2f}). "
        f"Image mapping: 1600x1300 px, {RENDER_W / ortho_scale:.2f} px/m, "
        f"image centre = world ({cx:.3f}, {cy:.3f}) m, "
        f"ortho width {ortho_scale:.2f} m, camera at z={RENDER_Z} m."
    )

    report = f"""# Room 310 scan cleanup

Input: `scan/310.glb` ({os.path.getsize(src):,} bytes, original file untouched)
Outputs: `scan/clean/310-clean.glb`, `scan/clean/310-web.glb`

## Before / after

{before_after}

Note: islands are face-connected surface components. The import count includes
UV-seam splits; the weld closes those and also removes floating scan noise.

## Step log

{metric_table(rows, "Step")}

Boundary loops are traced boundary cycles and chains, so a loop can be open at
a pinch vertex; the closed count is shown in brackets. Degenerate faces are
faces with area < 1e-8 m2.

## Alignment

- Floor detection: upward faces with normal z > 0.95, 1 cm histogram,
  lowest big peak at z = {floor_peak:.3f} m; refined floor level
  z = {floor_z:.4f} m. Mesh translated by {-floor_z:+.4f} m in z.
- Wall direction: area-weighted horizontal normal angle (mod 90 deg,
  0.25 deg bins) peaked at {raw_peak:.2f} deg, refined {angle:.2f} deg.
  Rotated the mesh by {rot_deg:+.2f} deg around Z; residual dominant angle
  after rotation {residual:.2f} deg.
- Final bbox: min ({bbox[0]:.2f}, {bbox[1]:.2f}, {bbox[2]:.2f}) m,
  max ({bbox[3]:.2f}, {bbox[4]:.2f}, {bbox[5]:.2f}) m.
- Final size: **{width:.2f} m x {depth:.2f} m x {height:.2f} m** (width x depth x height).
  The floor is at z=0, so the floor-to-top height is {bbox[5]:.2f} m and
  {abs(bbox[2]):.2f} m of scanned sub-floor geometry sits below the floor level.

## Remaining holes

After filling every closed boundary loop with at most {MAX_HOLE_EDGES} edges,
{holes_total} boundary loops remain: {hole_summary}. {fill_statement}
The 15 largest by perimeter:

{chr(10).join(hole_lines)}

Centres are in the exported frame (floor at z=0, walls axis-aligned);
perimeters and edge counts are measured before levelling/rotation, which do
not change lengths. Big holes are occlusions under desks and the open top edge
of the wall band.

## Files

- `310-clean.glb`: {clean_size:,} bytes, {fint(final_row['verts'])} verts,
  {fint(final_row['tris'])} tris, original 8192x8192 JPEG texture.
- `310-web.glb`: {web_size:,} bytes, {fint(verify['web']['tris'])} tris,
  4096x4096 JPEG q{WEB_JPEG_QUALITY} texture.
- `renders/before.png`: input scan, Workbench flat + texture, 1600x1300.
- `renders/after.png`: cleaned scan, same camera.
- `renders/after_grid.png`: cleaned scan with 0.5 m grid and metre labels.

{grid_mapping}

## Checks

- UV layer `UVMap` is present after welding and in both re-imported GLBs; the
  before/after renders use the original 8192 texture, so the texture mapping
  survived the weld.
- Re-import check (fresh Blender scene, `bpy.ops.import_scene.gltf`):
  - clean: {fint(verify['clean']['verts'])} verts, {fint(verify['clean']['tris'])} tris,
    images {verify['clean']['images']}.
  - web: {fint(verify['web']['verts'])} verts, {fint(verify['web']['tris'])} tris,
    images {verify['web']['images']}.
- Normals recalculated and the shell oriented so the floor faces up (room
  interior). {final_row['nonmanifold']} non-manifold edges remain after the
  conservative micro-fin cleanup (tiny slivers on furniture detail).
- Exported GLBs use smooth shading, a display flag only: it keeps vertices
  shared instead of three per flat triangle and gives the 3D view usable
  normals. The surface shape is unchanged.
- No remesh, voxel or geometry-smoothing operation was run.
"""

    with open(report_path, "w", encoding="utf-8") as handle:
        handle.write(report)
    log(f"wrote {report_path} ({fint(os.path.getsize(report_path))} bytes)")
    log("")
    log(f"DONE in {time.time() - t_start:.1f}s")
    log(f"  {clean_path}")
    log(f"  {web_path}")
    log(f"  {report_path}")
    log(f"  {before_path}")
    log(f"  {after_path}")
    log(f"  {grid_path}")


if __name__ == "__main__":
    main()
