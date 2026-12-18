"""Still preview of the exported diorama room, exactly as the unlit app sees it.

Run from the repo root:

  flock scan/.blender.lock nice -n 19 blender -b --threads 2 --factory-startup \
      -P scripts/room3d/diorama/preview.py

Imports public/room3d/diorama/room.glb and the nine seated people, puts them on
their seats from the mockup, and renders design-shots/room3d/themes/
diorama-preview-view0.png at 1280x800 with an emission (flat, vertex colour)
material and no lights. Camera: ortho, 45 deg azimuth, 35 deg elevation.

DIORAMA_MODE=faces instead renders the 12 exported people, seated, in a
front three-quarter row with names, to design-shots/room3d/themes/
diorama-faces.png at 1600x500. DIORAMA_DIR and DIORAMA_SHOT override the asset
folder and output path (used while iterating).
"""
import bpy
import math
import os
import json
from mathutils import Vector as V

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
DIR = os.path.abspath(os.environ.get(
    "DIORAMA_DIR", os.path.join(ROOT, "public", "room3d", "diorama")))
THEMES = os.path.join(ROOT, "design-shots", "room3d", "themes")
MODE = os.environ.get("DIORAMA_MODE", "room")
SHOT_DEFAULT = {"faces": "diorama-faces.png", "zoom": "diorama-zoom-left.png",
                "zoom-left": "diorama-zoom-left.png",
                "zoom-right": "diorama-zoom-right.png"}.get(MODE, "diorama-preview-view0.png")
SHOT = os.path.abspath(os.environ.get("DIORAMA_SHOT", os.path.join(THEMES, SHOT_DEFAULT)))
os.makedirs(os.path.dirname(SHOT), exist_ok=True)

SEAT_Z = 0.46
SEATS = {   # seat: (x centre cm, row)
    1: (45, "top"), 2: (125, "top"), 3: (402, "top"), 4: (485, "top"),
    5: (560, "top"), 6: (45, "bot"), 7: (125, "bot"), 8: (402, "bot"),
    9: (485, "bot"), 10: (560, "bot"),
}
EDGE = {("top", "L"): 106, ("top", "C"): 110, ("top", "R"): 108,
        ("bot", "L"): 274, ("bot", "C"): 270, ("bot", "R"): 272}
ON_SEAT = {"lorenzo": 1, "andrea": 2, "marco": 3, "francesco": 4, "vladimiro": 5,
           "matteo": 6, "elia": 7, "chiara": 8, "taha": 10}


def seat_xyz(seat):
    xc, row = SEATS[seat]
    block = "L" if xc < 200 else ("C" if xc < 440 else "R")
    edge = EDGE[(row, block)]
    ry = edge - 25 if row == "top" else edge + 25
    return V((xc / 100.0, -ry / 100.0, SEAT_Z)), row


def clear():
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    for me in list(bpy.data.meshes):
        bpy.data.meshes.remove(me)
    for mat in list(bpy.data.materials):
        bpy.data.materials.remove(mat)


def import_glb(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    return [ob for ob in bpy.data.objects if ob not in before]


def linear(hex_):
    h = hex_.lstrip("#")
    out = []
    for i in (0, 2, 4):
        c = int(h[i:i + 2], 16) / 255.0
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return out


def preview_material(name):
    mat = bpy.data.materials.get(name)
    if mat is not None:
        return mat
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    for node in list(nt.nodes):
        nt.nodes.remove(node)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    em = nt.nodes.new("ShaderNodeEmission")
    vc = nt.nodes.new("ShaderNodeVertexColor")
    vc.layer_name = name
    em.inputs["Strength"].default_value = 1.0
    nt.links.new(vc.outputs["Color"], em.inputs["Color"])
    nt.links.new(em.outputs[0], out.inputs["Surface"])
    return mat


def flat_shade():
    for ob in bpy.data.objects:
        if ob.type != "MESH":
            continue
        me = ob.data
        if not me.color_attributes:
            continue
        ca = me.color_attributes.active_color or me.color_attributes[0]
        mat = preview_material(ca.name)
        me.materials.clear()
        me.materials.append(mat)
        for p in me.polygons:
            p.use_smooth = True


def ghost_material(layer):
    name = "ghost_" + layer
    mat = bpy.data.materials.get(name)
    if mat is not None:
        return mat
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    for node in list(nt.nodes):
        nt.nodes.remove(node)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    em = nt.nodes.new("ShaderNodeEmission")
    vc = nt.nodes.new("ShaderNodeVertexColor")
    vc.layer_name = layer
    em.inputs["Strength"].default_value = 1.0
    tr = nt.nodes.new("ShaderNodeBsdfTransparent")
    mix = nt.nodes.new("ShaderNodeMixShader")
    mix.inputs[0].default_value = 0.22
    nt.links.new(vc.outputs["Color"], em.inputs["Color"])
    nt.links.new(tr.outputs[0], mix.inputs[1])
    nt.links.new(em.outputs[0], mix.inputs[2])
    nt.links.new(mix.outputs[0], out.inputs["Surface"])
    try:
        mat.surface_render_method = "BLENDED"
    except Exception:
        pass
    try:
        mat.blend_method = "BLEND"
    except Exception:
        pass
    return mat


def ghost_monitors(cam, target):
    fwd = (target - cam.location).normalized()
    to_cam = -fwd
    deps = bpy.context.evaluated_depsgraph_get()
    ghosts = set()
    for key in ON_SEAT:
        root = bpy.data.objects.get("person-" + key)
        if root is None:
            continue
        head = root.location + V((0.0, 0.0, 0.78))
        origin = head + to_cam * 12.0
        hit, loc, nrm, idx, ob, mat = bpy.context.scene.ray_cast(
            deps, origin, -to_cam, distance=24.0)
        if hit and (ob.name.startswith("monitor-") or ob.name.startswith("laptop-")):
            ghosts.add(ob.name)
    print("GHOSTED", sorted(ghosts))
    for name in ghosts:
        ob = bpy.data.objects.get(name)
        if ob is None or ob.type != "MESH" or not ob.data.color_attributes:
            continue
        ca = ob.data.color_attributes.active_color or ob.data.color_attributes[0]
        mat = ghost_material(ca.name)
        ob.data.materials.clear()
        ob.data.materials.append(mat)


def hide_walls():
    for name in ("wall-e", "wall-s"):
        root = None
        for cand in bpy.data.objects:
            if cand.name == name or cand.name.startswith(name + "."):
                root = cand
                break
        if root is not None:
            for ob in [root] + list(root.children_recursive):
                ob.hide_render = True
                ob.hide_viewport = True


def head_box(key):
    obs = []
    for ob in bpy.data.objects:
        if ob.type != "MESH":
            continue
        names = [ob.name]
        p = ob.parent
        while p is not None:
            names.append(p.name)
            p = p.parent
        if "person-" + key in names:
            obs.append(ob)
    if not obs:
        return None
    lo = [1e9] * 3
    hi = [-1e9] * 3
    for ob in obs:
        for c in ob.bound_box:
            p = ob.matrix_world @ V(c)
            for i in range(3):
                lo[i] = min(lo[i], p[i])
                hi[i] = max(hi[i], p[i])
    return V(((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, hi[2]))


def main_faces():
    clear()
    keys = ["lorenzo", "matteo", "chiara", "francesco", "vladimiro", "elia",
            "marco", "andrea", "taha", "desensi", "saverio", "guest"]
    gap = 0.66
    az = math.radians(25.0)
    el = math.radians(11.0)
    hdir = V((math.sin(az), -math.cos(az), 0.0))
    fwd = -V((hdir.x * math.cos(el), hdir.y * math.cos(el), math.sin(el)))
    right = V((math.cos(az), math.sin(az), 0.0))
    persons = []
    for i, key in enumerate(keys):
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=os.path.join(DIR, "people", key + ".glb"))
        added = [ob for ob in bpy.data.objects if ob not in before]
        root = bpy.data.objects.get("person-" + key)
        if root is None:
            root = next((ob for ob in added if ob.parent is None), None)
        if root is None:
            continue
        xx = (i - (len(keys) - 1) / 2) * gap
        root.location = right * xx
        root.rotation_euler = (0.0, 0.0, 0.0)
        bpy.context.view_layer.update()
        meshes = [ob for ob in added if ob.type == "MESH"]
        lo = min((ob.matrix_world @ V(c)).z for ob in meshes for c in ob.bound_box)
        root.location.z -= lo
        bpy.context.view_layer.update()
        persons.append((root, meshes, xx))

    world = bpy.data.worlds.new("faces_world")
    bpy.context.scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    for node in list(nt.nodes):
        nt.nodes.remove(node)
    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    bg.inputs["Color"].default_value = (*linear("#F4EEE7"), 1.0)
    bg.inputs["Strength"].default_value = 1.0
    nt.links.new(bg.outputs[0], out.inputs["Surface"])

    target = V((0.0, 0.0, 0.56))
    cam_d = bpy.data.cameras.new("faces_cam")
    cam_d.type = "ORTHO"
    cam_d.ortho_scale = 9.3
    cam_d.clip_end = 80.0
    cam = bpy.data.objects.new("faces_cam", cam_d)
    bpy.context.scene.collection.objects.link(cam)
    bpy.context.scene.camera = cam
    cam.rotation_euler = fwd.to_track_quat("-Z", "Y").to_euler()
    cam.location = target - fwd * 20.0
    bpy.context.view_layer.update()
    up = cam.matrix_world.to_3x3() @ V((0, 1, 0))

    # the row runs along the camera's horizontal axis, so every figure sits at
    # the same image depth and shares one straight ground line
    label_z = -0.22
    head_pts = []
    for root, meshes, xx in persons:
        hi = max((ob.matrix_world @ V(c)).z for ob in meshes for c in ob.bound_box)
        head_pts.append(V((root.location.x, root.location.y, hi)))
    pts = list(head_pts)
    pts += [V((root.location.x, root.location.y, 0.0)) for root, _m, _x in persons]
    pts += [right * (-len(keys) * gap / 2) + V((0, 0, label_z)),
            right * (len(keys) * gap / 2) + V((0, 0, label_z))]
    proj = [((p - target).dot(right), (p - target).dot(up)) for p in pts]
    xs = [a for a, _ in proj]
    ys = [b for _, b in proj]
    wx, wy = max(xs) - min(xs), max(ys) - min(ys)
    cx, cy = (max(xs) + min(xs)) / 2, (max(ys) + min(ys)) / 2
    cam.location += right * cx + up * cy
    aspect = 2800.0 / 620.0
    cam_d.sensor_fit = "AUTO"
    cam_d.ortho_scale = max(wx, wy * aspect) * 1.03
    bpy.context.view_layer.update()

    flat_shade()

    label_mat = bpy.data.materials.new("faces_label")
    label_mat.use_nodes = True
    lnt = label_mat.node_tree
    for node in list(lnt.nodes):
        lnt.nodes.remove(node)
    lout = lnt.nodes.new("ShaderNodeOutputMaterial")
    lem = lnt.nodes.new("ShaderNodeEmission")
    lem.inputs["Color"].default_value = (*linear("#3A3A44"), 1.0)
    lem.inputs["Strength"].default_value = 1.0
    lnt.links.new(lem.outputs[0], lout.inputs["Surface"])
    labels = ["Lorenzo", "Matteo", "Chiara", "Francesco", "Vladimiro", "Elia",
              "Marco", "Andrea", "Taha", "De Sensi", "Saverio", "Guest"]
    for i, label in enumerate(labels):
        cu = bpy.data.curves.new("label_" + label, "FONT")
        cu.body = label
        cu.size = 0.10
        cu.align_x = "CENTER"
        cu.align_y = "CENTER"
        ob = bpy.data.objects.new("label_" + label, cu)
        ob.data.materials.append(label_mat)
        bpy.context.scene.collection.objects.link(ob)
        ob.location = right * ((i - (len(labels) - 1) / 2) * gap) + V((0.0, 0.0, label_z))
        ob.rotation_euler = (-fwd).to_track_quat("Z", "Y").to_euler()

    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.eevee.taa_render_samples = 32
    scene.render.resolution_x = 2800
    scene.render.resolution_y = 620
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = False
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.view_settings.exposure = 0.0
    scene.render.filepath = SHOT
    bpy.ops.render.render(write_still=True)
    print("WROTE", os.path.relpath(SHOT, ROOT))


def main():
    clear()
    import_glb(os.path.join(DIR, "room.glb"))
    hide_walls()

    for key, seat in ON_SEAT.items():
        root_name = "person-" + key
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=os.path.join(DIR, "people", key + ".glb"))
        added = [ob for ob in bpy.data.objects if ob not in before]
        root = bpy.data.objects.get(root_name)
        if root is None:
            for ob in added:
                if ob.parent is None:
                    root = ob
                    break
        p, row = seat_xyz(seat)
        root.location = p
        root.rotation_mode = "XYZ"
        root.rotation_euler = (0.0, 0.0, 0.0 if row == "top" else math.pi)

    bpy.context.view_layer.update()

    # gradient background like the approved mockup's post card
    world = bpy.data.worlds.new("preview_world")
    bpy.context.scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    for node in list(nt.nodes):
        nt.nodes.remove(node)
    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    tex = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.0
    ramp.color_ramp.elements[0].color = (*linear("#E7E6F6"), 1.0)
    ramp.color_ramp.elements[1].position = 1.0
    ramp.color_ramp.elements[1].color = (*linear("#FCF1E2"), 1.0)
    add = nt.nodes.new("ShaderNodeMath")
    add.operation = "ADD"
    half = nt.nodes.new("ShaderNodeMath")
    half.operation = "MULTIPLY"
    half.inputs[1].default_value = 0.5
    nt.links.new(tex.outputs["Window"], sep.inputs[0])
    nt.links.new(sep.outputs["X"], add.inputs[0])
    nt.links.new(sep.outputs["Y"], add.inputs[1])
    nt.links.new(add.outputs[0], half.inputs[0])
    nt.links.new(half.outputs[0], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bg.inputs["Color"])
    bg.inputs["Strength"].default_value = 1.0
    nt.links.new(bg.outputs[0], out.inputs["Surface"])

    # camera: mockup view0, ortho 45 / 35 (zoom crops the A/B or D/E desks)
    zoom = MODE in ("zoom", "zoom-left", "zoom-right")
    az = math.radians(45.0)
    el = math.radians(35.0)
    hdir = V((math.sin(az), -math.cos(az), 0.0))
    fwd = -V((hdir.x * math.cos(el), hdir.y * math.cos(el), math.sin(el)))
    if MODE == "zoom-right":
        target = V((4.55, -1.90, 0.62))
    elif zoom:
        target = V((1.15, -1.90, 0.62))
    else:
        target = V((3.0, -1.90, 0.62))
    cam_d = bpy.data.cameras.new("preview_cam")
    cam_d.type = "ORTHO"
    cam_d.clip_end = 80.0
    cam = bpy.data.objects.new("preview_cam", cam_d)
    bpy.context.scene.collection.objects.link(cam)
    bpy.context.scene.camera = cam
    cam.rotation_euler = fwd.to_track_quat("-Z", "Y").to_euler()
    cam.location = target - fwd * 20.0
    bpy.context.view_layer.update()
    right = cam.matrix_world.to_3x3() @ V((1, 0, 0))
    up = cam.matrix_world.to_3x3() @ V((0, 1, 0))

    if zoom:
        if MODE == "zoom-right":
            x0, x1, right_side = 3.55, 6.0, True
        else:
            x0, x1, right_side = 0.0, 2.35, False
        pts = [V((x, y, zz)) for x in (x0, x1) for y in (0.0, -3.05)
               for zz in (0.0, 1.80)]
        for key, seat in ON_SEAT.items():
            if (SEATS[seat][0] >= 400) == right_side:
                hb = head_box(key)
                if hb is not None:
                    pts.append(hb)
                    pts.append(V((hb.x, hb.y, hb.z + 0.04)))
    else:
        pts = [V((x, y, zz)) for x in (0.0, 6.0) for y in (0.0, -3.80)
               for zz in (0.0, -0.14)]
        pts += [V((0.0, 0.0, 2.55)), V((0.0, -3.80, 2.55)), V((6.0, 0.0, 2.55))]
        for key in ON_SEAT:
            hb = head_box(key)
            if hb is not None:
                pts.append(hb)
                pts.append(V((hb.x, hb.y, hb.z + 0.02)))
    proj = [((p - target).dot(right), (p - target).dot(up)) for p in pts]
    xs = [a for a, _ in proj]
    ys = [b for _, b in proj]
    wx, wy = max(xs) - min(xs), max(ys) - min(ys)
    cx, cy = (max(xs) + min(xs)) / 2, (max(ys) + min(ys)) / 2
    cam.location += right * cx + up * cy
    aspect = 1280.0 / 800.0
    cam_d.sensor_fit = "AUTO"
    cam_d.ortho_scale = max(wx, wy * aspect) * 1.03
    bpy.context.view_layer.update()
    flat_shade()
    ghost_monitors(cam, target)

    # a large emissive card behind the room gives the mockup's soft gradient
    # without adding any scene light
    bd = bpy.data.meshes.new("preview_backdrop")
    bd.from_pydata([(-24, -24, 0), (24, -24, 0), (24, 24, 0), (-24, 24, 0)],
                   [], [(0, 1, 2, 3)])
    bd.update()
    bd_ob = bpy.data.objects.new("preview_backdrop", bd)
    bpy.context.scene.collection.objects.link(bd_ob)
    bd_ob.location = target - fwd * 24.0
    bd_ob.rotation_euler = (-fwd).to_track_quat("Z", "Y").to_euler()
    bd_mat = bpy.data.materials.new("preview_backdrop_mat")
    bd_mat.use_nodes = True
    bnt = bd_mat.node_tree
    for node in list(bnt.nodes):
        bnt.nodes.remove(node)
    bout = bnt.nodes.new("ShaderNodeOutputMaterial")
    bem = bnt.nodes.new("ShaderNodeEmission")
    btc = bnt.nodes.new("ShaderNodeTexCoord")
    bsep = bnt.nodes.new("ShaderNodeSeparateXYZ")
    bramp = bnt.nodes.new("ShaderNodeValToRGB")
    bramp.color_ramp.elements[0].position = 0.0
    bramp.color_ramp.elements[0].color = (*linear("#E7E6F6"), 1.0)
    bramp.color_ramp.elements[1].position = 1.0
    bramp.color_ramp.elements[1].color = (*linear("#FCF1E2"), 1.0)
    badd = bnt.nodes.new("ShaderNodeMath")
    badd.operation = "ADD"
    bhalf = bnt.nodes.new("ShaderNodeMath")
    bhalf.operation = "MULTIPLY"
    bhalf.inputs[1].default_value = 0.5
    bnt.links.new(btc.outputs["Generated"], bsep.inputs[0])
    bnt.links.new(bsep.outputs["X"], badd.inputs[0])
    bnt.links.new(bsep.outputs["Y"], badd.inputs[1])
    bnt.links.new(badd.outputs[0], bhalf.inputs[0])
    bnt.links.new(bhalf.outputs[0], bramp.inputs["Fac"])
    bnt.links.new(bramp.outputs["Color"], bem.inputs["Color"])
    bnt.links.new(bem.outputs[0], bout.inputs["Surface"])
    bd.materials.append(bd_mat)

    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.eevee.taa_render_samples = 32
    scene.render.resolution_x = 1280
    scene.render.resolution_y = 800
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = False
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.view_settings.exposure = 0.0
    scene.render.filepath = SHOT
    bpy.ops.render.render(write_still=True)
    print("WROTE", os.path.relpath(SHOT, ROOT))


if __name__ == "__main__":
    if MODE == "faces":
        main_faces()
    else:
        main()
