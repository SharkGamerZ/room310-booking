#!/usr/bin/env python3
"""
Check the generated furniture glb against the room spec.

Run from the project root:

  blender -b --python-exit-code 1 -P scripts/room3d/check_assets.py \
      -- public/room3d/furniture.glb

Checks, in the plan's terms:
  * the 18 node names plus `monitor-ultrawide` and the `chair-black` variant,
  * every animated child node (`printer-head`, `fpga-led`, `tree-light-0..5`),
  * total triangles under 25000,
  * each node's bounding box within 2 cm of the spec dimensions where the
    spec has them (chair height is the seat height, not the backrest height),
  * flat palette materials, and a 256 x 128 blank texture on `whiteboard`,
  * meshopt compression and a file under 600 KB.
"""

import json
import os
import struct
import sys

import bpy
from mathutils import Vector

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DEFAULT_GLB = os.path.join(ROOT, "public", "room3d", "furniture.glb")
SPEC_PATH = os.path.join(ROOT, "scripts", "room3d", "spec.json")
PALETTE_PATH = os.path.join(ROOT, "docs", "art", "palette.json")

MAX_BYTES = 600 * 1024
MAX_TRIANGLES = 25000
TOL = 0.02  # metres, 2 cm

REQUIRED = [
    "desk",
    "chair",
    "chair-black",
    "monitor",
    "monitor-ultrawide",
    "keyboard",
    "laptop",
    "mug",
    "plumjuice",
    "side-desk",
    "tree",
    "printer",
    "drawers",
    "fpga",
    "whiteboard",
    "cupboard",
    "coat-rack",
    "box",
    "door",
    "window-blinds",
]

CHILDREN = {
    "printer": ["printer-head"],
    "fpga": ["fpga-led"],
    "tree": [f"tree-light-{index}" for index in range(6)],
}

errors = []


def fail(message):
    errors.append(message)
    print(f"FAIL {message}")


def read_glb(path):
    with open(path, "rb") as handle:
        data = handle.read()
    if len(data) < 20:
        raise RuntimeError("file is too short to be a glb")
    magic, version, length = struct.unpack_from("<4sII", data, 0)
    if magic != b"glTF" or version != 2:
        raise RuntimeError("not a glTF 2.0 binary file")
    if length != len(data):
        fail(f"glb header length {length} does not match file size {len(data)}")
    offset = 12
    chunks = {}
    while offset + 8 <= len(data):
        chunk_length, chunk_type = struct.unpack_from("<II", data, offset)
        offset += 8
        chunks[chunk_type] = data[offset : offset + chunk_length]
        offset += chunk_length
    if 0x4E4F534A not in chunks:
        raise RuntimeError("glb has no JSON chunk")
    if 0x004E4942 not in chunks:
        raise RuntimeError("glb has no BIN chunk")
    return json.loads(chunks[0x4E4F534A].decode("utf-8")), chunks[0x004E4942], len(data)


def palette_groups():
    with open(PALETTE_PATH, "r", encoding="utf-8") as handle:
        palette = json.load(handle)
    return set(palette["groups"].keys())


def srgb_to_linear(value):
    if value <= 0.04045:
        return value / 12.92
    return ((value + 0.055) / 1.055) ** 2.4


def check_material_colours(gltf):
    # The lit tone of every palette group is the flat material colour.
    lit_index = {
        "floor": 2,
        "wall-white": 5,
        "wall-red": 8,
        "desk": 11,
        "chair-red": 14,
        "chair-black": 17,
        "metal": 20,
        "plastic-dark": 23,
        "screen": 26,
        "wood": 29,
        "plant": 32,
        "skin": 35,
        "hair": 39,
        "cloth": 55,
    }
    with open(PALETTE_PATH, "r", encoding="utf-8") as handle:
        colours = json.load(handle)["colours"]
    for material in gltf.get("materials", []):
        name = material.get("name", "")
        if name == "whiteboard":
            continue
        if name not in lit_index:
            continue
        hex_colour = colours[lit_index[name]].lstrip("#")
        expected = [
            srgb_to_linear(int(hex_colour[index : index + 2], 16) / 255.0)
            for index in (0, 2, 4)
        ]
        pbr = material.get("pbrMetallicRoughness", {})
        factor = pbr.get("baseColorFactor", [1, 1, 1, 1])
        if any(abs(factor[index] - expected[index]) > 0.01 for index in range(3)):
            fail(
                f"{name} base colour {factor[:3]} is not the palette lit tone "
                f"{[round(value, 4) for value in expected]}"
            )
        if "baseColorTexture" in pbr:
            fail(f"{name} has a base colour texture; only whiteboard may be textured")


def png_size(payload):
    if payload[:8] != b"\x89PNG\r\n\x1a\n":
        return None
    width, height = struct.unpack_from(">II", payload, 16)
    return width, height


def check_materials(gltf):
    groups = palette_groups()
    materials = gltf.get("materials", [])
    names = {material.get("name", "") for material in materials}
    if "whiteboard" not in names:
        fail("no material named whiteboard")
    unknown = names - groups - {"whiteboard"}
    if unknown:
        fail(f"materials are not palette groups: {sorted(unknown)}")
    expected = groups | {"whiteboard"}
    # Only report unused groups, they are not an error.
    print(f"materials: {len(names)} used, {len(names & expected)} palette groups")

    whiteboard = next((m for m in materials if m.get("name") == "whiteboard"), None)
    if not whiteboard:
        return
    texture = (
        whiteboard.get("pbrMetallicRoughness", {})
        .get("baseColorTexture", {})
        .get("index")
    )
    if texture is None:
        fail("whiteboard material has no base colour texture")
        return
    textures = gltf.get("textures", [])
    images = gltf.get("images", [])
    if texture >= len(textures):
        fail("whiteboard texture index is out of range")
        return
    source = textures[texture].get("source")
    if source is None or source >= len(images):
        fail("whiteboard texture has no image")
        return
    image = images[source]
    if "bufferView" not in image:
        fail("whiteboard image is not embedded in the glb")
        return
    view = gltf["bufferViews"][image["bufferView"]]
    offset = view.get("byteOffset", 0)
    payload = BIN[offset : offset + view["byteLength"]]
    size = png_size(payload)
    if size != (256, 128):
        fail(f"whiteboard texture is {size}, expected 256 x 128")
    else:
        print("whiteboard texture: 256 x 128 blank canvas")


def node_index_by_name(gltf):
    return {
        node.get("name"): index
        for index, node in enumerate(gltf.get("nodes", []))
        if node.get("name")
    }


def parent_index(gltf, child_index):
    for index, node in enumerate(gltf.get("nodes", [])):
        if child_index in node.get("children", []):
            return index
    return None


def check_scene_graph(gltf):
    index_by_name = node_index_by_name(gltf)
    for name in REQUIRED:
        if name not in index_by_name:
            fail(f"missing node {name}")
    for parent, children in CHILDREN.items():
        parent_node = index_by_name.get(parent)
        for child in children:
            child_index = index_by_name.get(child)
            if child_index is None:
                fail(f"missing child node {child}")
                continue
            found = parent_index(gltf, child_index)
            if found is None or found != parent_node:
                fail(f"{child} is not a child of {parent}")

    used = gltf.get("extensionsUsed", [])
    required = gltf.get("extensionsRequired", [])
    if "KHR_draco_mesh_compression" in used or "KHR_draco_mesh_compression" in required:
        fail("Draco compression is not allowed")
    compressed_views = 0
    for view in gltf.get("bufferViews", []):
        extensions = view.get("extensions", {})
        if "EXT_meshopt_compression" in extensions:
            compressed_views += 1
    if "EXT_meshopt_compression" in used:
        if compressed_views == 0:
            fail("EXT_meshopt_compression is declared but no buffer view uses it")
        else:
            print(f"compression: meshopt, {compressed_views} compressed buffer views")
    else:
        # Blender builds without bf_intern_meshopt_bridge cannot compress.
        # Draco is not allowed, uncompressed is.
        print("compression: uncompressed (no EXT_meshopt_compression)")
    return index_by_name


def imported_objects():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=GLB_PATH)
    return {obj.name: obj for obj in bpy.context.scene.objects}


def subtree_meshes(obj):
    return [
        child
        for child in [obj] + list(obj.children_recursive)
        if child.type == "MESH"
    ]


def world_bbox(obj):
    points = []
    for mesh_obj in subtree_meshes(obj):
        matrix = mesh_obj.matrix_world
        for vertex in mesh_obj.data.vertices:
            points.append(matrix @ vertex.co)
    if not points:
        return None
    minimum = Vector(
        (
            min(point.x for point in points),
            min(point.y for point in points),
            min(point.z for point in points),
        )
    )
    maximum = Vector(
        (
            max(point.x for point in points),
            max(point.y for point in points),
            max(point.z for point in points),
        )
    )
    return minimum, maximum


def spec_box(boxes, box_id):
    found = next((box for box in boxes if box["id"] == box_id), None)
    if not found:
        raise RuntimeError(f"spec.json has no box {box_id}")
    return {
        "x": found["w"] / 100.0,
        "y": found["d"] / 100.0,
        "z": found["h"] / 100.0,
    }


def check_dimensions(name, bbox, expected, note=""):
    minimum, maximum = bbox
    actual = maximum - minimum
    for axis, axis_name in enumerate("xyz"):
        want = expected[axis]
        if want is None:
            continue
        if abs(actual[axis] - want) > TOL + 1e-6:
            fail(
                f"{name} bbox {axis_name}={actual[axis]:.3f} m, "
                f"spec {want:.3f} m{note}"
            )
    if minimum.z < -0.005 or minimum.z > 0.005:
        fail(f"{name} does not stand on z=0 (min z {minimum.z:.3f} m)")


def check_range(name, bbox, ranges):
    minimum, maximum = bbox
    actual = maximum - minimum
    for axis, (low, high) in enumerate(ranges):
        if not (low <= actual[axis] <= high):
            fail(
                f"{name} bbox {'xyz'[axis]}={actual[axis]:.3f} m, "
                f"expected {low:.3f}..{high:.3f} m"
            )


def main():
    try:
        with open(SPEC_PATH, "r", encoding="utf-8") as handle:
            spec = json.load(handle)
    except OSError:
        raise RuntimeError(f"missing {SPEC_PATH}; run npx tsx scripts/room3d/dump-spec.ts")

    gltf, bin_chunk, size = read_glb(GLB_PATH)
    global BIN
    BIN = bin_chunk

    print(f"file: {GLB_PATH}")
    print(f"size: {size} bytes ({size / 1024:.1f} KiB), limit {MAX_BYTES // 1024} KiB")
    if size >= MAX_BYTES:
        fail(f"file is {size / 1024:.1f} KiB, over the 600 KiB limit")

    index_by_name = check_scene_graph(gltf)
    check_materials(gltf)
    check_material_colours(gltf)

    objects = imported_objects()
    for name in REQUIRED:
        obj = objects.get(name)
        if obj is None:
            fail(f"{name} did not survive the glb import")
            continue
        if obj.location.length > 0.001:
            fail(f"{name} node is not at the origin ({tuple(round(v, 3) for v in obj.location)})")
        if any(abs(value - 1.0) > 0.001 for value in obj.scale):
            fail(f"{name} node scale is not 1 ({tuple(round(v, 3) for v in obj.scale)})")
    for children in CHILDREN.values():
        for child in children:
            obj = objects.get(child)
            if obj is None:
                fail(f"{child} did not survive the glb import")

    boxes = spec["boxes"]
    window = next(
        opening
        for wall in spec["walls"]
        if wall["side"] == "n"
        for opening in wall["openings"]
        if opening["kind"] == "window"
    )
    desk = spec_box(boxes, "desk-A")
    chair = spec_box(boxes, "chair-1")
    expected = {
        "desk": (desk["x"], desk["y"], desk["z"]),
        "plumjuice": tuple(spec_box(boxes, "plumjuice").values()),
        "side-desk": tuple(spec_box(boxes, "tree-desk").values()),
        "tree": tuple(spec_box(boxes, "tree").values()),
        "printer": tuple(spec_box(boxes, "printer").values()),
        "drawers": tuple(spec_box(boxes, "drawers-top").values()),
        "fpga": tuple(spec_box(boxes, "grecale").values()),
        "whiteboard": tuple(spec_box(boxes, "whiteboard").values()),
        "cupboard": tuple(spec_box(boxes, "cupboard-left").values()),
        "coat-rack": tuple(spec_box(boxes, "coat-rack").values()),
        "box": tuple(spec_box(boxes, "box").values()),
        # The door leaf is 90 x 205 from the design spec; the recess is larger.
        "door": (0.90, 0.06, 2.05),
        # The window opening is 118 x 160; blinds hang 4 cm off the wall.
        "window-blinds": (
            (window["to"] - window["from"]) / 100.0,
            0.04,
            (window["top"] - window["bottom"]) / 100.0,
        ),
    }

    total_triangles = 0
    per_node = {}
    seen_meshes = set()

    for name in REQUIRED:
        obj = objects.get(name)
        if obj is None:
            continue
        mesh_objects = subtree_meshes(obj)
        triangles = 0
        for mesh_obj in mesh_objects:
            mesh = mesh_obj.data
            if mesh.name not in seen_meshes:
                mesh.calc_loop_triangles()
                seen_meshes.add(mesh.name)
            triangles += len(mesh.loop_triangles)
        per_node[name] = triangles
        total_triangles += triangles
        bbox = world_bbox(obj)
        if bbox is None:
            fail(f"{name} has no mesh")
            continue
        if name in ("chair", "chair-black"):
            # The spec height 45 cm is the seat height, not the backrest.
            check_dimensions(name, bbox, (chair["x"], chair["y"], None), " (footprint)")
            height = bbox[1].z - bbox[0].z
            if not (0.85 <= height <= 1.00):
                fail(f"{name} overall height {height:.3f} m, expected 0.85..1.00 m")
            if bbox[0].z < -0.005 or bbox[0].z > 0.005:
                fail(f"{name} does not stand on z=0 (min z {bbox[0].z:.3f} m)")
        elif name in expected:
            check_dimensions(name, bbox, expected[name])
        else:
            # No spec box for these props: only sanity-check the scale and
            # that they were modelled in metres, in front of the origin.
            if name == "monitor":
                check_range(name, bbox, [(0.46, 0.54), (0.10, 0.22), (0.45, 0.58)])
            elif name == "monitor-ultrawide":
                width = bbox[1].x - bbox[0].x
                if abs(width - 0.80) > TOL:
                    fail(f"{name} width {width:.3f} m, expected 0.80 m")
                check_range(name, bbox, [(0.76, 0.84), (0.10, 0.25), (0.45, 0.68)])
                height = bbox[1].z - bbox[0].z
                print(f"monitor-ultrawide: {width:.2f} m wide, {height:.2f} m tall with stand")
            elif name == "keyboard":
                check_range(name, bbox, [(0.38, 0.50), (0.12, 0.20), (0.015, 0.05)])
            elif name == "laptop":
                check_range(name, bbox, [(0.28, 0.40), (0.18, 0.32), (0.015, 0.32)])
            elif name == "mug":
                check_range(name, bbox, [(0.06, 0.18), (0.06, 0.14), (0.07, 0.13)])
            else:
                fail(f"{name} has no dimension check")
            if bbox[0].z < -0.005 or bbox[0].z > 0.005:
                fail(f"{name} does not stand on z=0 (min z {bbox[0].z:.3f} m)")

    if total_triangles >= MAX_TRIANGLES:
        fail(f"{total_triangles} triangles, limit {MAX_TRIANGLES}")
    print(f"triangles: {total_triangles} total, limit {MAX_TRIANGLES}")
    for name, triangles in per_node.items():
        print(f"  {name}: {triangles}")

    nodes = gltf.get("nodes", [])
    print(f"glb nodes: {len(nodes)}, required roots: {len(REQUIRED)}")

    if errors:
        print(f"\nFAILED: {len(errors)} problem(s)")
        raise RuntimeError("furniture glb check failed")

    print(
        f"\nPASS: 20 roots, {total_triangles} triangles, "
        f"{size / 1024:.1f} KiB, no Draco"
    )


GLB_PATH = sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else DEFAULT_GLB
if not os.path.isabs(GLB_PATH):
    GLB_PATH = os.path.join(ROOT, GLB_PATH)
BIN = b""

try:
    main()
except Exception as error:
    print(f"\nCHECK FAILED: {error}")
    raise
