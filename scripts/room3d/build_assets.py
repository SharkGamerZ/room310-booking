#!/usr/bin/env python3
"""
Build the low-poly furniture glb for the 3D room.

Run from the project root:

  blender -b --python-exit-code 1 -P scripts/room3d/build_assets.py \
      -- public/room3d/furniture.glb

Units are metres in Blender. Every furniture kind is one mesh object named
after the kind, with its origin at the floor centre and its front towards -Y
(south). A few objects have animated child nodes: `printer-head`, `fpga-led`
and `tree-light-0..5`. Materials are flat palette colours, named after the
palette group. `whiteboard` is the one textured material: a blank 256 x 128
canvas on its face.

After exporting, the script renders a contact sheet of all nodes in a row at
the isometric angle (elevation 26.565 degrees, azimuth 45 degrees) with
Blender Workbench and material colours.
"""

import json
import math
import os
import sys

import bpy
from mathutils import Vector

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SPEC_PATH = os.path.join(ROOT, "scripts", "room3d", "spec.json")
PALETTE_PATH = os.path.join(ROOT, "docs", "art", "palette.json")
DEFAULT_GLB = os.path.join(ROOT, "public", "room3d", "furniture.glb")
DEFAULT_SHOT = os.path.join(ROOT, "design-shots", "room3d", "assets.png")

# Palette index for the lit tone of each group used by the furniture.
LIT_INDEX = {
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

MATERIALS = {}


def load_json(path):
    with open(path, "r", encoding="utf-8") as handle:
        return json.load(handle)


PALETTE = load_json(PALETTE_PATH)
SPEC = load_json(SPEC_PATH)


def spec_box(box_id):
    box = next((item for item in SPEC["boxes"] if item["id"] == box_id), None)
    if box is None:
        raise RuntimeError(f"spec.json has no box {box_id}")
    return box["w"] / 100.0, box["d"] / 100.0, box["h"] / 100.0


DESK = spec_box("desk-A")
CHAIR = spec_box("chair-1")
PLUMJUICE = spec_box("plumjuice")
SIDE_DESK = spec_box("tree-desk")
TREE = spec_box("tree")
PRINTER = spec_box("printer")
DRAWERS = spec_box("drawers-top")
FPGA = spec_box("grecale")
WHITEBOARD = spec_box("whiteboard")
CUPBOARD = spec_box("cupboard-left")
COAT_RACK = spec_box("coat-rack")
BOX = spec_box("box")

WINDOW = next(
    opening
    for wall in SPEC["walls"]
    if wall["side"] == "n"
    for opening in wall["openings"]
    if opening["kind"] == "window"
)
BLINDS = (
    (WINDOW["to"] - WINDOW["from"]) / 100.0,
    0.04,
    (WINDOW["top"] - WINDOW["bottom"]) / 100.0,
)
DOOR = (0.90, 0.06, 2.05)


def srgb_to_linear(value):
    if value <= 0.04045:
        return value / 12.92
    return ((value + 0.055) / 1.055) ** 2.4


def hex_rgba(colour, alpha=1.0):
    colour = colour.lstrip("#")
    return (
        srgb_to_linear(int(colour[0:2], 16) / 255.0),
        srgb_to_linear(int(colour[2:4], 16) / 255.0),
        srgb_to_linear(int(colour[4:6], 16) / 255.0),
        alpha,
    )


def make_whiteboard_material():
    lit = PALETTE["colours"][LIT_INDEX["desk"]]
    image = bpy.data.images.new("whiteboard-blank", width=256, height=128, alpha=False)
    image.colorspace_settings.name = "sRGB"
    pixel = hex_rgba(lit)
    pixels = [pixel[0], pixel[1], pixel[2], 1.0] * (256 * 128)
    image.pixels.foreach_set(pixels)
    image.pack()

    material = bpy.data.materials.new("whiteboard")
    material.use_nodes = True
    material.diffuse_color = hex_rgba(lit)
    nodes = material.node_tree.nodes
    links = material.node_tree.links
    bsdf = nodes.get("Principled BSDF")
    texture = nodes.new("ShaderNodeTexImage")
    texture.image = image
    texture.interpolation = "Closest"
    texture.location = (-320, 200)
    links.new(texture.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 1.0
    bsdf.inputs["Metallic"].default_value = 0.0
    return material


def material(group):
    if group in MATERIALS:
        return MATERIALS[group]
    if group == "whiteboard":
        material_object = make_whiteboard_material()
    else:
        if group not in LIT_INDEX:
            raise RuntimeError(f"no lit palette index for group {group}")
        colour = PALETTE["colours"][LIT_INDEX[group]]
        rgba = hex_rgba(colour)
        material_object = bpy.data.materials.new(group)
        material_object.use_nodes = True
        material_object.diffuse_color = rgba
        bsdf = material_object.node_tree.nodes.get("Principled BSDF")
        bsdf.inputs["Base Color"].default_value = rgba
        bsdf.inputs["Roughness"].default_value = 1.0
        bsdf.inputs["Metallic"].default_value = 0.0
        if "Specular IOR Level" in bsdf.inputs:
            bsdf.inputs["Specular IOR Level"].default_value = 0.0
    MATERIALS[group] = material_object
    return material_object


def add_box(parts, size, location, group, rotation=(0.0, 0.0, 0.0)):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=location, rotation=rotation)
    obj = bpy.context.object
    obj.scale = size
    obj.data.materials.append(material(group))
    parts.append(obj)
    return obj


def add_cylinder(parts, radius, depth, location, group, vertices=8, rotation=(0.0, 0.0, 0.0)):
    bpy.ops.mesh.primitive_cylinder_add(
        vertices=vertices,
        radius=radius,
        depth=depth,
        location=location,
        rotation=rotation,
    )
    obj = bpy.context.object
    obj.data.materials.append(material(group))
    parts.append(obj)
    return obj


def add_cone(parts, radius, depth, location, group, vertices=10):
    bpy.ops.mesh.primitive_cone_add(
        vertices=vertices,
        radius1=radius,
        radius2=0.0,
        depth=depth,
        location=location,
    )
    obj = bpy.context.object
    obj.data.materials.append(material(group))
    parts.append(obj)
    return obj


def add_torus(parts, major_radius, minor_radius, location, group, rotation=(0.0, 0.0, 0.0)):
    bpy.ops.mesh.primitive_torus_add(
        major_segments=8,
        minor_segments=4,
        major_radius=major_radius,
        minor_radius=minor_radius,
        location=location,
        rotation=rotation,
    )
    obj = bpy.context.object
    obj.data.materials.append(material(group))
    parts.append(obj)
    return obj


def add_rod(parts, start, end, radius, group, vertices=6):
    start = Vector(start)
    end = Vector(end)
    direction = end - start
    length = direction.length
    if length <= 0:
        raise ValueError("zero length rod")
    obj = add_cylinder(
        parts,
        radius,
        length,
        (start + end) / 2.0,
        group,
        vertices=vertices,
    )
    obj.rotation_mode = "QUATERNION"
    obj.rotation_quaternion = direction.to_track_quat("Z", "Y")
    return obj


def join_parts(parts, name, origin=(0.0, 0.0, 0.0)):
    if not parts:
        raise RuntimeError(f"no geometry for {name}")
    bpy.ops.object.select_all(action="DESELECT")
    for part in parts:
        part.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    # Bake rotation and scale into the meshes, so the joined node itself stays
    # at identity and its bounding box is a tight world-space box.
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = name
    obj.data.name = name
    bpy.context.scene.cursor.location = origin
    bpy.ops.object.origin_set(type="ORIGIN_CURSOR")
    obj.select_set(False)
    return obj


def parent_child(child, parent):
    child.parent = parent
    child.matrix_parent_inverse = parent.matrix_world.inverted()


# ---------------------------------------------------------------------------
# Models. Each returns a root object whose origin is (0, 0, 0).


def build_desk():
    width, depth, height = DESK
    parts = []
    top_height = 0.035
    add_box(parts, (width, depth, top_height), (0, 0, height - top_height / 2), "desk")
    panel_height = height - top_height
    panel_thickness = 0.02
    for side in (-1, 1):
        add_box(
            parts,
            (panel_thickness, depth - 0.04, panel_height),
            (side * (width / 2 - panel_thickness / 2), 0, panel_height / 2),
            "desk",
        )
    # A shallow back rail stiffens the frame, like the reference desk.
    add_box(
        parts,
        (width - 0.10, 0.02, 0.10),
        (0, depth / 2 - 0.035, height - top_height - 0.06),
        "desk",
    )
    return join_parts(parts, "desk")


def build_chair(name, cloth_group):
    width, depth, seat_height = CHAIR
    parts = []
    for index in range(5):
        angle = math.radians(90 + index * 72)
        direction = Vector((math.sin(angle), math.cos(angle), 0.0))
        start = direction * 0.025 + Vector((0, 0, 0.075))
        end = direction * 0.19 + Vector((0, 0, 0.048))
        add_rod(parts, start, end, 0.017, "metal", 6)
        caster = direction * 0.202 + Vector((0, 0, 0.03))
        add_box(parts, (0.038, 0.038, 0.06), caster, "plastic-dark")

    add_cylinder(parts, 0.032, 0.32, (0, 0, 0.24), "metal", vertices=8)
    add_box(parts, (0.13, 0.13, 0.03), (0, 0, 0.415), "plastic-dark")
    # Seat top at 45 cm.
    add_box(parts, (0.44, 0.42, 0.06), (0, 0, seat_height - 0.03), cloth_group)
    # Backrest, slightly thinner than the seat.
    add_box(parts, (0.40, 0.05, 0.47), (0, 0.195, 0.695), cloth_group)
    add_box(parts, (0.05, 0.03, 0.20), (0, 0.195, 0.47), "plastic-dark")
    # Armrests.
    for side in (-1, 1):
        add_box(parts, (0.028, 0.028, 0.18), (side * 0.202, 0.02, 0.54), "metal")
        add_box(parts, (0.05, 0.26, 0.035), (side * 0.202, 0.03, 0.6475), cloth_group)
    return join_parts(parts, name)


def build_monitor(name, width, panel_height):
    parts = []
    base_width = min(0.28, width * 0.5)
    add_box(parts, (base_width, 0.18, 0.015), (0, 0.035, 0.0075), "metal")
    add_box(parts, (0.05, 0.035, 0.16), (0, 0.045, 0.095), "metal")
    panel_bottom = 0.175
    panel_centre = panel_bottom + panel_height / 2
    add_box(parts, (width, 0.035, panel_height), (0, 0, panel_centre), "plastic-dark")
    add_box(
        parts,
        (width - 0.045, 0.004, panel_height - 0.05),
        (0, -0.0175, panel_centre),
        "screen",
    )
    # Small back bulge for the electronics.
    add_box(
        parts,
        (width * 0.38, 0.022, panel_height * 0.5),
        (0, 0.028, panel_centre),
        "plastic-dark",
    )
    return join_parts(parts, name)


def build_keyboard():
    parts = []
    add_box(parts, (0.44, 0.15, 0.018), (0, 0, 0.009), "plastic-dark")
    for row, y in enumerate((-0.046, 0.0, 0.046)):
        add_box(parts, (0.40, 0.032, 0.008), (0, y, 0.022), "chair-black")
    add_box(parts, (0.15, 0.03, 0.008), (0, 0.066, 0.022), "chair-black")
    return join_parts(parts, "keyboard")


def build_laptop():
    parts = []
    add_box(parts, (0.34, 0.24, 0.016), (0, 0, 0.008), "metal")
    add_box(parts, (0.30, 0.155, 0.002), (0, -0.025, 0.017), "plastic-dark")
    add_box(parts, (0.34, 0.014, 0.22), (0, 0.113, 0.126), "metal")
    add_box(parts, (0.31, 0.002, 0.19), (0, 0.1055, 0.126), "screen")
    return join_parts(parts, "laptop")


def build_mug():
    parts = []
    add_cylinder(parts, 0.042, 0.10, (0, 0, 0.05), "desk", vertices=10)
    add_cylinder(parts, 0.0435, 0.018, (0, 0, 0.055), "chair-red", vertices=10)
    add_torus(parts, 0.022, 0.006, (0.048, 0, 0.05), "desk", rotation=(0, math.pi / 2, 0))
    return join_parts(parts, "mug")


def build_plumjuice():
    width, depth, height = PLUMJUICE
    parts = []
    post = 0.026
    for side_x in (-1, 1):
        for side_y in (-1, 1):
            add_box(
                parts,
                (post, post, height - 0.02),
                (
                    side_x * (width / 2 - post / 2),
                    side_y * (depth / 2 - post / 2),
                    (height - 0.02) / 2,
                ),
                "metal",
            )
    for z in (0.28, 0.68):
        add_box(parts, (width - 0.04, depth - 0.04, 0.028), (0, 0, z), "desk")
    # Top handle, reaching exactly the 110 cm spec height.
    add_rod(
        parts,
        (-width / 2, depth / 2 - 0.02, height - 0.02),
        (width / 2, depth / 2 - 0.02, height - 0.02),
        0.02,
        "metal",
        8,
    )
    # Two small server boxes on the lower shelf, with LEDs and cables.
    for index, z in enumerate((0.305, 0.375)):
        add_box(parts, (0.34, 0.36, 0.06), (-0.06, 0.0, z), "chair-black")
        add_box(parts, (0.30, 0.004, 0.045), (-0.06, -0.183, z), "plastic-dark")
        for led in range(4):
            add_box(
                parts,
                (0.012, 0.004, 0.008),
                (-0.17 + led * 0.05, -0.186, z + 0.012),
                "cloth" if led % 2 else "plant",
            )
    add_box(parts, (0.30, 0.22, 0.055), (0.05, 0.02, 0.72), "chair-black")
    for led in range(3):
        add_box(parts, (0.01, 0.004, 0.008), (-0.05 + led * 0.04, -0.092, 0.735), "cloth")
    # Cables loop from the server backs to the shelf edge and up to the switch.
    add_rod(parts, (0.08, 0.18, 0.35), (0.24, 0.21, 0.31), 0.006, "plastic-dark")
    add_rod(parts, (0.24, 0.21, 0.31), (0.25, 0.09, 0.30), 0.006, "plastic-dark")
    add_rod(parts, (0.12, 0.18, 0.40), (0.24, 0.17, 0.52), 0.006, "plastic-dark")
    add_rod(parts, (0.24, 0.17, 0.52), (0.18, 0.12, 0.695), 0.006, "plastic-dark")
    return join_parts(parts, "plumjuice")


def build_side_desk():
    width, depth, height = SIDE_DESK
    parts = []
    top_height = 0.03
    add_box(parts, (width, depth, top_height), (0, 0, height - top_height / 2), "desk")
    leg = 0.03
    for side_x in (-1, 1):
        for side_y in (-1, 1):
            add_box(
                parts,
                (leg, leg, height - top_height),
                (
                    side_x * (width / 2 - leg / 2 - 0.01),
                    side_y * (depth / 2 - leg / 2 - 0.01),
                    (height - top_height) / 2,
                ),
                "desk",
            )
    add_box(parts, (width - 0.10, depth - 0.10, 0.02), (0, 0, 0.20), "desk")
    return join_parts(parts, "side-desk")


def build_tree():
    width, depth, height = TREE
    parts = []
    pot_width = min(width * 0.58, 0.12)
    pot_height = 0.08
    add_cylinder(parts, pot_width / 2, pot_height, (0, 0, pot_height / 2), "wood", vertices=8)
    add_cylinder(parts, 0.012, 0.18, (0, 0, pot_height + 0.09), "wood", vertices=6)
    radius = min(width, depth) / 2
    cones = (
        (radius, 0.34, 0.21),
        (radius * 0.80, 0.32, 0.42),
        (radius * 0.58, 0.34, 0.63),
        (radius * 0.22, 0.12, 0.84),
    )
    for cone_radius, cone_height, centre in cones:
        add_cone(parts, cone_radius, cone_height, (0, 0, centre), "plant")

    root = join_parts(parts, "tree")

    lights = (
        (-0.048, -0.058, 0.28),
        (0.055, -0.045, 0.36),
        (-0.030, 0.060, 0.47),
        (0.048, 0.035, 0.55),
        (-0.040, -0.030, 0.65),
        (0.028, 0.042, 0.75),
    )
    for index, position in enumerate(lights):
        light_parts = []
        add_box(light_parts, (0.013, 0.013, 0.013), position, "cloth")
        light = join_parts(light_parts, f"tree-light-{index}", origin=position)
        parent_child(light, root)
    return root


def build_printer():
    width, depth, height = PRINTER
    parts = []
    base = 0.03
    add_box(parts, (width, depth, base), (0, 0, base / 2), "plastic-dark")
    post = 0.03
    for side_x in (-1, 1):
        for side_y in (-1, 1):
            add_box(
                parts,
                (post, post, height - base - 0.02),
                (
                    side_x * (width / 2 - 0.025),
                    side_y * (depth / 2 - 0.025),
                    base + (height - base - 0.02) / 2,
                ),
                "metal",
            )
    # Top frame.
    for side_y in (-1, 1):
        add_box(
            parts,
            (width, 0.03, 0.03),
            (0, side_y * (depth / 2 - 0.025), height - 0.015),
            "metal",
        )
    for side_x in (-1, 1):
        add_box(
            parts,
            (0.03, depth - 0.08, 0.03),
            (side_x * (width / 2 - 0.025), 0, height - 0.015),
            "metal",
        )
    add_box(parts, (0.40, 0.30, 0.012), (0, 0, 0.145), "metal")
    for side_x in (-1, 1):
        add_box(parts, (0.02, 0.34, 0.02), (side_x * 0.22, 0, 0.13), "chair-black")
        add_cylinder(parts, 0.008, 0.32, (side_x * 0.245, 0.15, 0.30), "metal", vertices=6)
    add_box(parts, (width - 0.09, 0.025, 0.03), (0, 0.02, 0.40), "metal")
    # Control box and filament spool sit inside the frame.
    add_box(parts, (0.11, 0.025, 0.07), (0.20, -0.185, 0.10), "chair-black")
    add_box(parts, (0.06, 0.004, 0.025), (0.20, -0.199, 0.105), "screen")
    add_cylinder(
        parts, 0.06, 0.035, (0.20, 0.15, 0.38), "cloth", vertices=10,
        rotation=(math.pi / 2, 0, 0),
    )
    add_rod(parts, (0.20, 0.09, 0.38), (0.20, 0.20, 0.38), 0.006, "metal")

    root = join_parts(parts, "printer")

    pivot = (0.0, 0.02, 0.40)
    head_parts = []
    add_box(head_parts, (0.082, 0.072, 0.075), (0, 0.02, 0.3625), "chair-black")
    add_box(head_parts, (0.03, 0.03, 0.035), (0.0, 0.02, 0.315), "metal")
    add_cone(head_parts, 0.012, 0.025, (0, 0.02, 0.295), "metal", vertices=8)
    add_box(head_parts, (0.018, 0.018, 0.03), (0.052, 0.02, 0.37), "screen")
    head = join_parts(head_parts, "printer-head", origin=pivot)
    parent_child(head, root)
    return root


def build_drawers():
    width, depth, height = DRAWERS
    parts = []
    add_box(parts, (width - 0.02, depth - 0.02, 0.04), (0, 0, 0.02), "desk")
    add_box(parts, (width - 0.02, depth - 0.02, height - 0.08), (0, 0, height / 2), "desk")
    add_box(parts, (width, depth, 0.04), (0, 0, height - 0.02), "desk")
    for z in (0.10, 0.30, 0.50):
        add_box(parts, (width - 0.06, 0.012, 0.17), (0, -depth / 2 + 0.004, z), "desk")
        add_box(parts, (0.12, 0.012, 0.018), (0, -depth / 2 - 0.008, z), "metal")
    return join_parts(parts, "drawers")


def build_fpga():
    width, depth, height = FPGA
    parts = []
    for side_x in (-1, 1):
        add_box(parts, (0.05, depth - 0.04, 0.02), (side_x * 0.18, 0, 0.01), "plastic-dark")
    add_box(parts, (width, depth - 0.02, height - 0.02), (0, 0, height / 2 + 0.01), "chair-black")
    add_box(parts, (width - 0.06, 0.008, height - 0.10), (0, -depth / 2 + 0.001, height / 2), "metal")
    for z in (0.10, 0.14, 0.18):
        add_box(parts, (0.36, 0.006, 0.014), (0, -depth / 2 - 0.002, z), "plastic-dark")
    for index, x in enumerate((-0.17, -0.13, -0.09)):
        add_box(
            parts,
            (0.01, 0.004, 0.01),
            (x, -depth / 2 - 0.003, 0.52),
            "plant" if index == 0 else "cloth",
        )
    add_box(parts, (width - 0.10, 0.02, 0.02), (0, depth / 2 - 0.02, height - 0.05), "metal")

    root = join_parts(parts, "fpga")
    pivot = (0.15, -depth / 2 - 0.004, 0.46)
    led_parts = []
    add_box(led_parts, (0.022, 0.008, 0.014), pivot, "cloth")
    led = join_parts(led_parts, "fpga-led", origin=pivot)
    parent_child(led, root)
    return root


def build_whiteboard():
    width, depth, height = WHITEBOARD
    parts = []
    frame = 0.04
    # Frame bars.
    for z in (frame / 2, height - frame / 2):
        add_box(parts, (width, depth, frame), (0, 0, z), "metal")
    for side_x in (-1, 1):
        add_box(
            parts,
            (frame, depth, height - 2 * frame),
            (side_x * (width / 2 - frame / 2), 0, height / 2),
            "metal",
        )
    add_box(parts, (width - 2 * frame, depth * 0.75, height - 2 * frame), (0, 0.002, height / 2), "desk")

    face_width = width - 2 * frame
    face_height = height - 2 * frame
    mesh = bpy.data.meshes.new("whiteboard-face")
    half = face_width / 2
    bottom = frame
    top = height - frame
    vertices = [
        (-half, -depth / 2 - 0.0005, bottom),
        (half, -depth / 2 - 0.0005, bottom),
        (half, -depth / 2 - 0.0005, top),
        (-half, -depth / 2 - 0.0005, top),
    ]
    mesh.from_pydata(vertices, [], [(0, 1, 2, 3)])
    mesh.update()
    uv_layer = mesh.uv_layers.new(name="UVMap")
    for loop, uv in zip(mesh.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
        uv_layer.data[loop.index].uv = uv
    face = bpy.data.objects.new("whiteboard-face", mesh)
    bpy.context.scene.collection.objects.link(face)
    face.data.materials.append(material("whiteboard"))
    parts.append(face)
    return join_parts(parts, "whiteboard")


def build_cupboard():
    width, depth, height = CUPBOARD
    parts = []
    body_depth = depth - 0.01
    add_box(parts, (width, body_depth, height), (0, 0.005, height / 2), "desk")
    door_width = (width - 0.03) / 2
    door_height = height - 0.04
    for side in (-1, 1):
        centre_x = side * (door_width / 2 + 0.0075)
        add_box(
            parts,
            (door_width, 0.012, door_height),
            (centre_x, -body_depth / 2 + 0.0052, height / 2),
            "desk",
        )
        add_box(
            parts,
            (0.015, 0.012, 0.30),
            (side * 0.07, -body_depth / 2 - 0.006, height / 2),
            "metal",
        )
    return join_parts(parts, "cupboard")


def build_coat_rack():
    width, depth, height = COAT_RACK
    radius = min(width, depth) / 2
    parts = []
    for index in range(4):
        angle = math.radians(index * 90)
        direction = Vector((math.sin(angle), math.cos(angle), 0))
        add_rod(
            parts,
            (0, 0, 0.035),
            (direction * (radius - 0.008) + Vector((0, 0, 0.035))),
            0.009,
            "metal",
            6,
        )
        add_box(
            parts,
            (0.025, 0.025, 0.025),
            direction * (radius - 0.012) + Vector((0, 0, 0.0125)),
            "metal",
        )
    add_cylinder(parts, 0.018, height - 0.06, (0, 0, (height - 0.06) / 2 + 0.03), "metal", vertices=8)
    add_cylinder(parts, 0.024, 0.03, (0, 0, height - 0.015), "wood", vertices=8)
    for index in range(4):
        angle = math.radians(45 + index * 90)
        direction = Vector((math.sin(angle), math.cos(angle), 0))
        start = direction * 0.012 + Vector((0, 0, 1.58))
        end = direction * (radius - 0.006) + Vector((0, 0, 1.66))
        add_rod(parts, start, end, 0.007, "wood", 6)
    return join_parts(parts, "coat-rack")


def build_box():
    width, depth, height = BOX
    parts = []
    body_height = height - 0.04
    add_box(parts, (width, depth, body_height), (0, 0, body_height / 2), "wood")
    for side in (-1, 1):
        add_box(
            parts,
            (width, depth / 2 - 0.004, 0.04),
            (0, side * (depth / 4), height - 0.02),
            "wood",
        )
    add_box(parts, (0.055, depth, 0.002), (0, 0, height + 0.001), "wall-white")
    add_box(parts, (0.10, 0.003, 0.07), (0, -depth / 2 - 0.0015, height * 0.62), "wall-white")
    return join_parts(parts, "box")


def build_door():
    width, depth, height = DOOR
    parts = []
    frame = 0.05
    for side_x in (-1, 1):
        add_box(parts, (frame, depth, height), (side_x * (width / 2 - frame / 2), 0, height / 2), "metal")
    for z, bar_height in ((height - 0.04, 0.08), (0.04, 0.08)):
        add_box(parts, (width, depth, bar_height), (0, 0, z), "metal")
    add_box(parts, (width - 2 * frame, 0.012, height - 0.16), (0, 0, height / 2), "screen")
    add_box(parts, (0.022, 0.012, 0.32), (0.35, -depth / 2 - 0.006, height * 0.54), "metal")
    for z in (height * 0.54 - 0.12, height * 0.54 + 0.12):
        add_box(parts, (0.022, 0.022, 0.022), (0.35, -depth / 2 + 0.001, z), "metal")
    return join_parts(parts, "door")


def build_blinds():
    width, depth, height = BLINDS
    parts = []
    add_box(parts, (width, depth, 0.04), (0, 0, height - 0.02), "metal")
    slat_count = 12
    pitch = width / slat_count
    slat_width = pitch - 0.006
    slat_height = height - 0.08
    for index in range(slat_count):
        x = -width / 2 + pitch * (index + 0.5)
        angle = math.radians(22 if index % 2 == 0 else -22)
        add_box(
            parts,
            (slat_width, 0.012, slat_height),
            (x, 0, 0.04 + slat_height / 2),
            "wall-white",
            rotation=(0, 0, angle),
        )
    add_box(parts, (width, 0.02, 0.02), (0, 0, 0.01), "metal")
    return join_parts(parts, "window-blinds")


BUILDERS = [
    ("desk", build_desk),
    ("chair", lambda: build_chair("chair", "chair-red")),
    ("chair-black", lambda: build_chair("chair-black", "chair-black")),
    ("monitor", lambda: build_monitor("monitor", 0.50, 0.30)),
    ("monitor-ultrawide", lambda: build_monitor("monitor-ultrawide", 0.80, 0.34)),
    ("keyboard", build_keyboard),
    ("laptop", build_laptop),
    ("mug", build_mug),
    ("plumjuice", build_plumjuice),
    ("side-desk", build_side_desk),
    ("tree", build_tree),
    ("printer", build_printer),
    ("drawers", build_drawers),
    ("fpga", build_fpga),
    ("whiteboard", build_whiteboard),
    ("cupboard", build_cupboard),
    ("coat-rack", build_coat_rack),
    ("box", build_box),
    ("door", build_door),
    ("window-blinds", build_blinds),
]


# ---------------------------------------------------------------------------
# Export and contact sheet.


def export_glb(path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    args = dict(
        filepath=path,
        export_format="GLB",
        export_yup=True,
        use_selection=False,
        export_apply=False,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_cameras=False,
        export_lights=False,
        export_animations=False,
        export_extras=False,
    )
    try:
        from io_scene_gltf2 import is_meshopt_available

        meshopt = bool(is_meshopt_available())
    except Exception:
        meshopt = False
    if meshopt:
        args["export_meshopt_compression_enable"] = True
        args["export_meshopt_extension"] = "EXT_meshopt_compression"
    else:
        print(
            "meshopt unavailable in this Blender build "
            "(bf_intern_meshopt_bridge missing); exporting uncompressed, no Draco"
        )
    try:
        bpy.ops.export_scene.gltf(**args)
    except Exception as error:  # pragma: no cover - depends on the Blender build
        if not meshopt:
            raise
        print(f"meshopt export failed ({error}); exporting uncompressed, no Draco")
        args.pop("export_meshopt_compression_enable")
        args.pop("export_meshopt_extension")
        bpy.ops.export_scene.gltf(**args)
        meshopt = False
    size = os.path.getsize(path)
    print(f"exported {path}: {size} bytes ({size / 1024:.1f} KiB), meshopt={meshopt}")
    return meshopt


def object_bbox(obj):
    points = []
    for child in [obj] + list(obj.children_recursive):
        if child.type != "MESH":
            continue
        matrix = child.matrix_world
        for vertex in child.data.vertices:
            points.append(matrix @ vertex.co)
    if not points:
        return None
    return (
        Vector((min(point.x for point in points), min(point.y for point in points), min(point.z for point in points))),
        Vector((max(point.x for point in points), max(point.y for point in points), max(point.z for point in points))),
    )


def render_contact_sheet(roots, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)

    bbox = None
    for root in roots:
        current = object_bbox(root)
        if current is None:
            continue
        if bbox is None:
            bbox = [current[0].copy(), current[1].copy()]
        else:
            bbox[0] = Vector((min(bbox[0].x, current[0].x), min(bbox[0].y, current[0].y), min(bbox[0].z, current[0].z)))
            bbox[1] = Vector((max(bbox[1].x, current[1].x), max(bbox[1].y, current[1].y), max(bbox[1].z, current[1].z)))

    centre = (bbox[0] + bbox[1]) / 2
    elevation = math.atan(0.5)
    direction = Vector(
        (
            math.cos(elevation) / math.sqrt(2),
            -math.cos(elevation) / math.sqrt(2),
            math.sin(elevation),
        )
    )

    camera_data = bpy.data.cameras.new("contact-sheet")
    camera_data.type = "ORTHO"
    camera_data.ortho_scale = 28.0
    camera_data.clip_start = 0.1
    camera_data.clip_end = 200.0
    camera = bpy.data.objects.new("contact-sheet", camera_data)
    bpy.context.scene.collection.objects.link(camera)
    camera.location = centre + direction * 40.0
    look = centre - camera.location
    camera.rotation_euler = look.to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.camera = camera

    rotation = camera.rotation_euler.to_matrix()
    right = rotation @ Vector((1, 0, 0))
    up = rotation @ Vector((0, 1, 0))

    # Billboard labels above each object.
    label_material = material("wall-white")
    for index, root in enumerate(roots):
        current = object_bbox(root)
        if current is None:
            continue
        anchor = Vector(
            (
                (current[0].x + current[1].x) / 2,
                (current[0].y + current[1].y) / 2,
                current[1].z,
            )
        ) + up * (0.16 + 0.18 * (index % 2))
        curve = bpy.data.curves.new(f"label-{root.name}", "FONT")
        curve.body = root.name
        curve.size = 0.13
        curve.align_x = "CENTER"
        curve.align_y = "BOTTOM"
        curve.materials.append(label_material)
        text = bpy.data.objects.new(f"label-{root.name}", curve)
        bpy.context.scene.collection.objects.link(text)
        text.location = anchor
        text.rotation_euler = camera.rotation_euler

    bpy.context.view_layer.update()

    # Fit the camera to every asset and label in camera space.
    points = []
    for obj in bpy.context.scene.objects:
        if obj.type not in ("MESH", "FONT"):
            continue
        if obj.name.startswith("label-"):
            block = obj
            for corner in block.bound_box:
                points.append(block.matrix_world @ Vector(corner))
        else:
            current = object_bbox(obj)
            if current is None or obj.parent is not None:
                continue
            for x in (current[0].x, current[1].x):
                for y in (current[0].y, current[1].y):
                    for z in (current[0].z, current[1].z):
                        points.append(Vector((x, y, z)))

    inverse = rotation.transposed()
    local = [inverse @ (point - camera.location) for point in points]
    minimum_x = min(point.x for point in local)
    maximum_x = max(point.x for point in local)
    minimum_y = min(point.y for point in local)
    maximum_y = max(point.y for point in local)
    width = maximum_x - minimum_x
    height = maximum_y - minimum_y
    shift = right * ((minimum_x + maximum_x) / 2) + up * ((minimum_y + maximum_y) / 2)
    camera.location += shift

    resolution_x = 6400
    resolution_y = 900
    aspect = resolution_x / resolution_y
    camera_data.ortho_scale = max(width * 1.04, height * 1.06 * aspect)

    scene = bpy.context.scene
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.render.resolution_x = resolution_x
    scene.render.resolution_y = resolution_y
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = False
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.image_settings.compression = 80
    scene.render.filepath = path
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"

    shading = scene.display.shading
    shading.light = "STUDIO"
    shading.color_type = "MATERIAL"
    shading.show_shadows = False
    shading.show_cavity = True
    shading.cavity_type = "BOTH"
    shading.curvature_ridge_factor = 1.2
    shading.curvature_valley_factor = 0.8
    shading.show_object_outline = False
    shading.show_specular_highlight = False
    shading.background_type = "VIEWPORT"
    shading.background_color = (0.20, 0.21, 0.19)

    bpy.ops.render.render(write_still=True)
    print(f"contact sheet: {path} ({resolution_x} x {resolution_y})")


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0

    roots = []
    for name, builder in BUILDERS:
        root = builder()
        roots.append(root)

    args = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    glb_path = args[0] if args else DEFAULT_GLB
    shot_path = args[1] if len(args) > 1 else DEFAULT_SHOT
    if not os.path.isabs(glb_path):
        glb_path = os.path.join(ROOT, glb_path)
    if not os.path.isabs(shot_path):
        shot_path = os.path.join(ROOT, shot_path)

    compressed = export_glb(glb_path)
    print(f"nodes: {len(roots)}, meshopt: {compressed}")

    # Lay the exported nodes out for the contact sheet. The glb itself keeps
    # every root at the origin.
    positions = []
    cursor = 0.0
    right = Vector((1.0, 1.0, 0.0)).normalized()
    for root in roots:
        bbox = object_bbox(root)
        if bbox is not None:
            projected_width = (bbox[1].x - bbox[0].x) * abs(right.x) + (bbox[1].y - bbox[0].y) * abs(right.y)
        else:
            projected_width = 1.0
        # Place the row along the camera's right vector so it reads as one
        # horizontal row at the isometric angle.
        cursor += projected_width / 2
        root.location = right * cursor
        positions.append((root.name, cursor))
        cursor += projected_width / 2 + 0.55

    bpy.context.view_layer.update()

    for name, position in positions:
        print(f"  {name} at row offset {position:.2f} m")

    render_contact_sheet(roots, shot_path)


main()
