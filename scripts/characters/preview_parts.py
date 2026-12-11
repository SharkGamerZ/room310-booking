#!/usr/bin/env python3
"""Look at built parts: assemble the reference character from part glbs and render it in Blender.

  node scripts/room3d/decompress-glb.mjs public/room3d/habbo/parts design-shots/.scratch/parts-plain
  flock scan/.blender.lock nice -n 19 blender -b --factory-startup \
      --python scripts/characters/preview_parts.py -- <out-dir> <part-id> [<part-id> ...]

Reads the plain (decompressed) glbs written by build_parts.py with its own small glTF reader, so it also
proves the files are well formed. It places the rig nodes the way the runtime assembler must (the pivot
table of docs/characters/PARTS-SDK.md section 3), paints the face cell of the atlas from the legacy
face grid, and renders seated and standing views (front-left, side, back) with flat colours.
Reference build only; this is a tool for part authors, not the runtime.
"""

import json
import math
import os
import struct
import sys

import bpy
import bmesh
from mathutils import Vector

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.join(ROOT, 'scripts', 'characters'))

from lib.body import reference_frame  # noqa: E402
from lib.face import face_grid  # noqa: E402

PLAIN = os.path.join(ROOT, 'design-shots', '.scratch', 'parts-plain')
INDEX = os.path.join(ROOT, 'parts', 'index.json')


def read_glb(path):
    with open(path, 'rb') as handle:
        data = handle.read()
    offset = 12
    gltf = binary = None
    while offset < len(data):
        length, kind = struct.unpack_from('<II', data, offset)
        chunk = data[offset + 8:offset + 8 + length]
        if kind == 0x4E4F534A:
            gltf = json.loads(chunk.decode('utf-8'))
        elif kind == 0x004E4942:
            binary = chunk
        offset += 8 + length
    return gltf, binary


def accessor(gltf, binary, index):
    acc = gltf['accessors'][index]
    view = gltf['bufferViews'][acc['bufferView']]
    width = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3}[acc['type']]
    fmt = {5126: 'f', 5123: 'H', 5125: 'I'}[acc['componentType']]
    start = view.get('byteOffset', 0) + acc.get('byteOffset', 0)
    values = struct.unpack_from('<%d%s' % (acc['count'] * width, fmt), binary, start)
    return [values[i * width:(i + 1) * width] for i in range(acc['count'])]


def walk_nodes(gltf, binary):
    """Yield (container name, [(material name, rgb, tris)]) for every top-level node and its children."""
    def collect(index):
        node = gltf['nodes'][index]
        prims = []
        if 'mesh' in node:
            for prim in gltf['meshes'][node['mesh']]['primitives']:
                position = accessor(gltf, binary, prim['attributes']['POSITION'])
                uv = (accessor(gltf, binary, prim['attributes']['TEXCOORD_0'])
                      if 'TEXCOORD_0' in prim['attributes'] else None)
                indices = [i[0] for i in accessor(gltf, binary, prim['indices'])]
                material = gltf['materials'][prim['material']]
                rgb = material['pbrMetallicRoughness']['baseColorFactor'][:3]
                prims.append((material['name'], rgb, [(position[i], uv[i] if uv else None) for i in indices]))
        for child in node.get('children', []):
            prims.extend(collect(child))
        return prims
    for top in gltf['scenes'][0]['nodes']:
        yield gltf['nodes'][top]['name'], collect(top)


def pivots(seated):
    """Rig node pivots in glTF coordinates (metres): the origin is the cushion (seated) or the floor.

    The torso node pivots at the hips, so standing it sits at the leg length."""
    f = reference_frame(seated)
    root = f['t0'] if seated else 0.0
    return {
        'torso': (0.0, 0.0 if seated else f['t0'] / 100.0, 0.0),
        'legs': (0.0, 0.0, 0.0),
        'head': (0.0, (f['h0'] - root) / 100.0, 0.0),
        'arm-l': (f['armX'] / 100.0, (f['shoulderZ'] - root) / 100.0, 0.0),
        'arm-r': (-f['armX'] / 100.0, (f['shoulderZ'] - root) / 100.0, 0.0),
    }


def face_image():
    """The reference face in the 128 x 384 atlas, face cell painted, the rest magenta (bottom-left origin)."""
    w, h = 128, 384
    px = [1.0, 0.0, 1.0, 1.0] * (w * h)
    def hexrgb(text):
        text = text.lstrip('#')
        return [int(text[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]
    skin = hexrgb('#e8b592')
    palette = {'b': hexrgb('#3a2a23'), 'w': hexrgb('#fbfbf6'), 'p': hexrgb('#2c201b'),
               'n': hexrgb('#ddb08e'), 'm': hexrgb('#9a4b3c')}
    grid = face_grid({})
    for y in range(64):
        for x in range(32):
            colour = palette.get(grid[y // 4][x // 4], skin)
            i = (y * w + x) * 4
            px[i:i + 3] = colour
    image = bpy.data.images.new('atlas', w, h, alpha=True)
    image.pixels = px
    image.pack()
    return image


def build_scene(gltf_parts, seated, image):
    table = pivots(seated)
    objects = []
    materials = {}
    for part_id, (gltf, binary) in gltf_parts.items():
        for name, prims in walk_nodes(gltf, binary):
            base = name.split('@')[0].split('#')[0]
            suffix = name.split('@')[1].split('#')[0] if '@' in name else None
            if suffix and suffix not in (('desk', 'seated') if seated else ('hang', 'stand')):
                continue
            offset = table[base]
            for material, rgb, tris in prims:
                bm = bmesh.new()
                uv_layer = bm.loops.layers.uv.new('uv')
                for k in range(0, len(tris), 3):
                    corners = tris[k:k + 3]
                    verts = []
                    for (x, y, z), _ in corners:
                        gx, gy, gz = x + offset[0], y + offset[1], z + offset[2]
                        verts.append(bm.verts.new((gx, -gz, gy)))
                    try:
                        face = bm.faces.new(verts)
                    except ValueError:
                        continue
                    for loop, (_, uv) in zip(face.loops, corners):
                        if uv is not None:
                            loop[uv_layer].uv = (uv[0], 1.0 - uv[1])
                me = bpy.data.meshes.new('%s-%s' % (part_id, name))
                bm.to_mesh(me)
                bm.free()
                key = (material, tuple(rgb))
                if key not in materials:
                    mat = bpy.data.materials.new(material)
                    if material == 'atlas':
                        mat.use_nodes = True
                        tex = mat.node_tree.nodes.new('ShaderNodeTexImage')
                        tex.image = image
                        tex.interpolation = 'Closest'
                        mat.node_tree.nodes.active = tex
                        mat.node_tree.links.new(tex.outputs['Color'],
                                                mat.node_tree.nodes['Principled BSDF'].inputs['Base Color'])
                    mat.diffuse_color = (*rgb, 1.0)
                    materials[key] = mat
                me.materials.append(materials[key])
                ob = bpy.data.objects.new(me.name, me)
                bpy.context.scene.collection.objects.link(ob)
                objects.append(ob)
    return objects


def render(out_path, seated, azimuth):
    scene = bpy.context.scene
    cam = bpy.data.objects.get('cam') or bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    if cam.name not in scene.collection.objects:
        scene.collection.objects.link(cam)
    cam.data.type = 'ORTHO'
    cam.data.ortho_scale = 2.0
    centre = Vector((0, 0, 0.35 if seated else 0.72))
    a = math.radians(azimuth)
    cam.location = centre + Vector((math.sin(a) * 4, -math.cos(a) * 4, 0.9))
    direction = centre - cam.location
    cam.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
    scene.camera = cam
    scene.render.resolution_x, scene.render.resolution_y = 380, 560
    scene.render.filepath = out_path
    bpy.ops.render.render(write_still=True)


def main():
    args = sys.argv[sys.argv.index('--') + 1:]
    out_dir, ids = args[0], args[1:]
    os.makedirs(out_dir, exist_ok=True)
    with open(INDEX, encoding='utf-8') as handle:
        index = json.load(handle)['parts']
    scene = bpy.context.scene
    for stock in list(bpy.data.objects):
        bpy.data.objects.remove(stock, do_unlink=True)
    scene.render.engine = 'BLENDER_WORKBENCH'
    shading = scene.display.shading
    shading.light, shading.color_type = 'FLAT', 'TEXTURE'
    shading.show_object_outline = True
    scene.view_settings.view_transform = 'Standard'
    scene.world = bpy.data.worlds.new('w')
    scene.world.color = (0.95, 0.94, 0.90)
    image = face_image()
    for seated in (True, False):
        gltf_parts = {}
        for part_id in ids:
            entry = index[part_id]
            for kind in ('seated', 'stand'):
                rel = entry['files'][kind]
                if rel:
                    gltf_parts['%s:%s' % (part_id, kind)] = read_glb(os.path.join(PLAIN, rel))
        objects = build_scene(gltf_parts, seated, image)
        for name, azimuth in (('front-left', 35), ('side', 90), ('back', 180)):
            render(os.path.join(out_dir, '%s-%s.png' % ('seated' if seated else 'stand', name)),
                   seated, azimuth)
        for ob in objects:
            bpy.data.objects.remove(ob, do_unlink=True)


if __name__ == '__main__':
    main()
