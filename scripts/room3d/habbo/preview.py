#!/usr/bin/env python3
"""Render the habbo verification still: room.glb with the seated people.

Run from the project root:

  flock scan/.blender.lock nice -n 19 blender -b --threads 2 \
      --factory-startup -P scripts/room3d/habbo/preview.py

Writes design-shots/room3d/themes/habbo-preview-view0.png at 1280x800.
View 0 is the mockup's camera: 45 degree azimuth, 30 degree elevation, ortho.
The two front walls (south and east) are hidden, exactly as the app does for
this view. The people come from archive/legacy-people/people/*.glb and are put
on the seat points from scripts/mockups-opus/habbo/full_scene.py.
"""

import math
import os

import bpy
from mathutils import Vector

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
ROOM = os.path.join(ROOT, "public", "room3d", "habbo", "room.glb")
PEOPLE = os.path.join(ROOT, "archive", "legacy-people", "people")
OUT = os.path.join(ROOT, "design-shots", "room3d", "themes", "habbo-preview-view0.png")

W, H = 1280, 800
SEAT_TOP = 0.48
# seat number: (room x, room y, facing deg, person key)
SEATS = {
    1: (45, 85, 90, 'lorenzo'),
    2: (125, 85, 90, 'matteo'),
    3: (402, 85, 90, 'chiara'),
    4: (482, 85, 90, 'francesco'),
    5: (560, 85, 90, 'vladimiro'),
    6: (45, 295, 270, 'elia'),
    7: (125, 295, 270, 'marco'),
    8: (402, 295, 270, 'andrea'),
    9: (485, 314, 255, None),
    10: (560, 295, 270, 'taha'),
}
SKIP = {'desensi', 'pontarelli', 'saverio'}  # standing places, not part of the view


def clear():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def import_room():
    bpy.ops.import_scene.gltf(filepath=ROOM)
    hidden = []
    for ob in bpy.data.objects:
        if ob.name in ('wall-s', 'wall-e'):
            ob.hide_render = True
            ob.hide_set(True)
            hidden.append(ob.name)
    return hidden


def import_person(key):
    bpy.ops.import_scene.gltf(filepath=os.path.join(PEOPLE, key + '.glb'))
    root = bpy.data.objects.get('person-' + key)
    if root is None:
        raise RuntimeError('person-%s root not imported' % key)
    return root


def place_people():
    placed = []
    for n, (x, y, facing, key) in sorted(SEATS.items()):
        if not key or key in SKIP:
            continue
        root = import_person(key)
        root.location = (x / 100.0, -y / 100.0, SEAT_TOP)
        root.rotation_mode = 'XYZ'
        root.rotation_euler = (0.0, 0.0, 0.0 if facing == 90 else math.pi)
        placed.append(key)
        bpy.context.view_layer.update()
    return placed


def material_viewport_colours():
    for mat in bpy.data.materials:
        if not mat.use_nodes:
            continue
        bsdf = mat.node_tree.nodes.get('Principled BSDF')
        if bsdf is not None:
            mat.diffuse_color = bsdf.inputs['Base Color'].default_value
        mat.roughness = 1.0
        mat.metallic = 0.0


def setup_camera():
    elev = math.radians(30.0)
    az = math.radians(45.0)
    data = bpy.data.cameras.new('cam')
    data.type = 'ORTHO'
    cam = bpy.data.objects.new('cam', data)
    bpy.context.scene.collection.objects.link(cam)
    bpy.context.scene.camera = cam
    cam.rotation_euler = (math.pi / 2 - elev, 0, az)
    bpy.context.view_layer.update()
    rot = cam.rotation_euler.to_matrix()
    right, up, back = rot.col[0].copy(), rot.col[1].copy(), rot.col[2].copy()

    # visible geometry: floor rectangle plus the two full-height back walls
    pts = []
    for x in (0.0, 6.0):
        for y in (0.0, 3.8):
            pts.append(Vector((x, -y, 0.0)))
    for x in (0.0, 6.0):
        pts.append(Vector((x, 0.0, 2.5)))       # north wall top
    for y in (0.0, 3.8):
        pts.append(Vector((0.0, -y, 2.5)))      # west wall top
    us = [p.dot(right) for p in pts]
    vs = [p.dot(up) for p in pts]
    umin, umax, vmin, vmax = min(us), max(us), min(vs), max(vs)
    scale_w = (umax - umin) * W / (W - 16)
    scale_h = (vmax - vmin) * W / (H - 16)
    data.ortho_scale = max(scale_w, scale_h)
    centre = right * ((umin + umax) / 2) + up * ((vmin + vmax) / 2)
    cam.location = centre + back * 20.0
    data.clip_start = 0.1
    data.clip_end = 100.0
    bpy.context.view_layer.update()
    return cam


def setup_render():
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_WORKBENCH'
    scene.render.resolution_x = W
    scene.render.resolution_y = H
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = False
    scene.render.dither_intensity = 0.0
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGBA'
    scene.render.image_settings.color_depth = '8'
    scene.display.render_aa = '8'
    shading = scene.display.shading
    shading.light = 'FLAT'
    shading.color_type = 'MATERIAL'
    shading.show_shadows = False
    shading.show_cavity = False
    shading.show_specular_highlight = False
    shading.show_object_outline = False
    shading.show_xray = False
    shading.background_type = 'VIEWPORT'
    shading.background_color = (0.578, 0.598, 0.547)
    scene.view_settings.view_transform = 'Standard'
    scene.view_settings.look = 'None'
    scene.view_settings.exposure = 0.0
    scene.view_settings.gamma = 1.0


def main():
    clear()
    hidden = import_room()
    material_viewport_colours()
    placed = place_people()
    setup_render()
    setup_camera()
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    bpy.context.scene.render.filepath = OUT
    bpy.ops.render.render(write_still=True)
    print('hidden walls:', ', '.join(hidden))
    print('people:', ', '.join(placed))
    print('wrote', OUT)


if __name__ == '__main__':
    main()
