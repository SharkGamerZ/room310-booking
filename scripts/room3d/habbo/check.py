#!/usr/bin/env python3
"""Check the habbo room, the roster and the part pack with the Python standard library.

Run from the project root:

  python3 scripts/room3d/habbo/check.py            room, props, roster, parts, pack, manifest
  python3 scripts/room3d/habbo/check.py --legacy   also the archived baked people (archive/legacy-people)

Parses the GLB container directly (JSON chunk + BIN chunk), walks the node
hierarchy, and checks the contract in docs/specs/2026-12-07-room-themes-contract.md:

  * all files exist, the manifest lists the 13 keys with the real heights;
  * roster (T20): characters/<active set>/*.json are exactly the 13 people, their body.height
    equals the manifest, public/room3d/habbo/characters.json carries them (plus `default-new`),
    every worn part and head exists in parts/index.slim.json with a seated glb on disk;
  * pack (T20): parts/pack.json offsets and sizes match pack.seated.bin / pack.stand.bin, each
    slice (of the gunzipped pack) is a glb of its recorded length, the roster pack file stays under 600 KB;
  * room nodes wall-n/e/s/w, floor, desk-A..E, chair-1..10, monitor-<seat>,
    laptop-<seat> are present;
  * with --legacy: people roots are person-<key> with torso, head, arm-l, arm-r children;
  * room top at the real 2.9 m walls; person props under props/ (manifest,
    flat, small, prop-<person>-<name> roots; only Matteo's koi screen is textured);
  * every seated head top is 0.55..1.00 m above the person origin;
  * room bbox x is in [0, 6.05] and z in [0, 3.85] after the glTF Y-up swap;
  * the room has no textures, images, cameras or lights, and every room
    material is a flat base colour; every person has exactly one small (256 px
    max) embedded PNG base-colour texture, NEAREST filtered, no mipmaps;
  * triangle counts are printed per file and in total.

Exits 0 only when every check passes.
"""

import json
import math
import os
import struct
import sys
import zlib

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
OUT = os.path.join(ROOT, "public", "room3d", "habbo")
ROOM = os.path.join(OUT, "room.glb")
# T20: the baked per-person glbs moved out of the app folder (checked only with --legacy).
LEGACY = os.path.join(ROOT, "archive", "legacy-people")
PEOPLE = os.path.join(LEGACY, "people")
STANDING = os.path.join(LEGACY, "standing")
LEGACY_MANIFEST = os.path.join(LEGACY, "manifest.json")
MANIFEST = os.path.join(OUT, "manifest.json")
PARTS = os.path.join(OUT, "parts")
CHARACTERS_JSON = os.path.join(OUT, "characters.json")
CHARACTERS_DIR = os.path.join(ROOT, "characters")
PACK_GZIP_LIMIT = 600 * 1024
NEW_CHARACTER_SLUG = 'default-new'

KEYS = ['lorenzo', 'matteo', 'chiara', 'francesco', 'vladimiro', 'elia', 'marco', 'andrea', 'taha',
        'desensi', 'pontarelli', 'saverio', 'guest']
HEIGHTS = {'lorenzo': 1.75, 'matteo': 1.75, 'chiara': 1.50, 'francesco': 1.88, 'vladimiro': 1.75,
           'elia': 1.75, 'marco': 1.75, 'andrea': 1.75, 'taha': 1.78, 'desensi': 1.98,
           'pontarelli': 1.80, 'saverio': 1.75, 'guest': 1.75}
# Standing variants: every key once, the six mug poses and De Sensi pointing.
STANDING_FILES = {key: key for key in KEYS}
STANDING_FILES.update({key + '-mug': key for key in
                       ('lorenzo', 'matteo', 'chiara', 'elia', 'marco', 'andrea')})
STANDING_FILES['desensi-point'] = 'desensi'
ROOM_NODES = (['wall-n', 'wall-e', 'wall-s', 'wall-w', 'floor', 'floor-recess'] +
              ['wall-%s-low' % side for side in 'nesw'] +
              ['desk-' + d for d in 'ABCDE'] +
              ['chair-%d' % n for n in range(1, 11)] +
              ['monitor-%d' % n for n in (1, 2, 3, 4, 5, 6, 7, 8, 10)] +
              ['ceiling', 'tree', 'plumjuice', 'printer', 'drawers', 'wall-s-recess'])
# Seat 9 has no monitor; seat 7's laptop became its fixed flat monitor (owner,
# 2026-12-09). Laptops now follow their owners as person props.
ROOM_GONE_NODES = ['monitor-9', 'laptop-7']
PROPS_DIR = os.path.join(OUT, 'props')
PROPS_MANIFEST = os.path.join(PROPS_DIR, 'manifest.json')
# person -> expected prop files; only Matteo's laptop carries a texture (koi).
PROP_FILES = {'andrea': ['andrea/kit.glb'], 'chiara': ['chiara/laptop.glb'],
              'matteo': ['matteo/laptop.glb'], 'marco': ['marco/desk.glb', 'marco/nightstand.glb']}
PROP_TEXTURED = {'matteo/laptop.glb'}
GONE_NODES = ['label-plumjuice', 'label-maestrale', 'label-grecale']
PEOPLE_CHILDREN = ['torso', 'head', 'arm-l', 'arm-r']

problems = []
stats = {}


def fail(message):
    problems.append(message)


def check(condition, message):
    if not condition:
        fail(message)
    return condition


def read_glb(path):
    with open(path, 'rb') as handle:
        data = handle.read()
    magic, version, length = struct.unpack_from('<III', data, 0)
    if magic != 0x46546C67:
        raise ValueError('%s is not a GLB' % path)
    if version != 2:
        raise ValueError('%s is glTF version %d, expected 2' % (path, version))
    if length != len(data):
        raise ValueError('%s length header %d != file size %d' % (path, length, len(data)))
    offset = 12
    gltf = None
    binary = b''
    while offset < length:
        chunk_length, chunk_type = struct.unpack_from('<II', data, offset)
        chunk = data[offset + 8:offset + 8 + chunk_length]
        if chunk_type == 0x4E4F534A:
            gltf = json.loads(chunk.decode('utf-8'))
        elif chunk_type == 0x004E4942:
            binary = chunk
        offset += 8 + chunk_length
    if gltf is None:
        raise ValueError('%s has no JSON chunk' % path)
    return gltf, binary


def mat_identity():
    return [[1.0 if i == j else 0.0 for j in range(4)] for i in range(4)]


def mat_mul(a, b):
    return [[sum(a[i][k] * b[k][j] for k in range(4)) for j in range(4)] for i in range(4)]


def mat_apply(m, point):
    x, y, z = point
    return (m[0][0] * x + m[0][1] * y + m[0][2] * z + m[0][3],
            m[1][0] * x + m[1][1] * y + m[1][2] * z + m[1][3],
            m[2][0] * x + m[2][1] * y + m[2][2] * z + m[2][3])


def node_matrix(node):
    if 'matrix' in node:
        c = node['matrix']  # column-major
        return [[c[0], c[4], c[8], c[12]],
                [c[1], c[5], c[9], c[13]],
                [c[2], c[6], c[10], c[14]],
                [c[3], c[7], c[11], c[15]]]
    matrix = mat_identity()
    if 'scale' in node:
        s = node['scale']
        matrix = mat_mul(matrix, [[s[0], 0, 0, 0], [0, s[1], 0, 0], [0, 0, s[2], 0], [0, 0, 0, 1]])
    if 'rotation' in node:
        x, y, z, w = node['rotation']
        r = [[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 0],
             [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 0],
             [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y), 0],
             [0, 0, 0, 1]]
        matrix = mat_mul(matrix, r)
    if 'translation' in node:
        t = node['translation']
        matrix = mat_mul(matrix, [[1, 0, 0, t[0]], [0, 1, 0, t[1]], [0, 0, 1, t[2]], [0, 0, 0, 1]])
    return matrix


def mesh_bbox(gltf, mesh_index, matrix):
    lo = [math.inf, math.inf, math.inf]
    hi = [-math.inf, -math.inf, -math.inf]
    mesh = gltf['meshes'][mesh_index]
    for primitive in mesh.get('primitives', []):
        accessor = gltf['accessors'][primitive['attributes']['POSITION']]
        if 'min' not in accessor or 'max' not in accessor:
            raise ValueError('POSITION accessor without min/max in mesh %s' % mesh.get('name'))
        amin, amax = accessor['min'], accessor['max']
        for cx in (amin[0], amax[0]):
            for cy in (amin[1], amax[1]):
                for cz in (amin[2], amax[2]):
                    p = mat_apply(matrix, (cx, cy, cz))
                    for i in range(3):
                        lo[i] = min(lo[i], p[i])
                        hi[i] = max(hi[i], p[i])
    return lo, hi


def mesh_tris(gltf, mesh_index):
    total = 0
    mesh = gltf['meshes'][mesh_index]
    for primitive in mesh.get('primitives', []):
        if primitive.get('mode', 4) != 4:
            continue
        if 'indices' in primitive:
            total += gltf['accessors'][primitive['indices']]['count'] // 3
        else:
            total += gltf['accessors'][primitive['attributes']['POSITION']]['count'] // 3
    return total


def walk(gltf, index, parent, found, totals):
    node = gltf['nodes'][index]
    world = mat_mul(parent, node_matrix(node))
    name = node.get('name', '')
    if name:
        if name in found:
            fail('duplicate node name %r' % name)
        found[name] = (index, world)
    if 'mesh' in node:
        lo, hi = mesh_bbox(gltf, node['mesh'], world)
        for i in range(3):
            totals[0][i] = min(totals[0][i], lo[i])
            totals[1][i] = max(totals[1][i], hi[i])
        totals[2] += mesh_tris(gltf, node['mesh'])
    for child in node.get('children', []):
        walk(gltf, child, world, found, totals)


def scene_stats(gltf):
    found = {}
    totals = [[math.inf, math.inf, math.inf], [-math.inf, -math.inf, -math.inf], 0]
    for index in gltf.get('scenes', [{}])[gltf.get('scene', 0)].get('nodes', []):
        walk(gltf, index, mat_identity(), found, totals)
    return found, totals


def png_size(data):
    if data[:8] != b'\x89PNG\r\n\x1a\n':
        raise ValueError('embedded image is not a PNG')
    width, height = struct.unpack('>II', data[16:24])
    return width, height


def image_bytes(gltf, binary, image):
    view = gltf['bufferViews'][image['bufferView']]
    start = view.get('byteOffset', 0)
    return binary[start:start + view['byteLength']]


def check_flat(gltf, label, binary=b'', allow_texture=False):
    check(not gltf.get('cameras'), '%s has cameras' % label)
    extensions = gltf.get('extensionsUsed', [])
    check('KHR_lights_punctual' not in extensions, '%s has punctual lights' % label)
    check('KHR_texture_basisu' not in extensions, '%s uses compressed textures' % label)
    check(not gltf.get('animations'), '%s has animations' % label)

    images = gltf.get('images', [])
    textures = gltf.get('textures', [])
    samplers = gltf.get('samplers', [])
    if allow_texture:
        check(len(images) == 1, '%s has %d images, expected exactly one' % (label, len(images)))
        check(len(textures) == 1, '%s has %d textures, expected exactly one' % (label, len(textures)))
        check(len(samplers) == 1, '%s has %d samplers, expected exactly one' % (label, len(samplers)))
        for image in images:
            if not check('bufferView' in image, '%s image is not embedded' % label):
                continue
            try:
                width, height = png_size(image_bytes(gltf, binary, image))
            except (KeyError, IndexError, struct.error, ValueError) as error:
                fail('%s embedded image is unreadable (%s)' % (label, error))
                continue
            check(max(width, height) <= 256,
                  '%s texture is %dx%d, over the 256 px limit' % (label, width, height))
            check(image.get('mimeType') == 'image/png',
                  '%s image mimeType is %r, expected image/png' % (label, image.get('mimeType')))
        for sampler in samplers:
            check(sampler.get('magFilter') == 9728 and sampler.get('minFilter') == 9728,
                  '%s texture sampler is not NEAREST filtered' % label)
            check(sampler.get('wrapS', 33071) == 33071 and
                  sampler.get('wrapT', 33071) == 33071,
                  '%s texture sampler does not clamp to edge' % label)
    else:
        check(not images, '%s has images' % label)
        check(not textures, '%s has textures' % label)
        check(not samplers, '%s has samplers' % label)

    textured = 0
    for material in gltf.get('materials', []):
        pbr = material.get('pbrMetallicRoughness', {})
        if 'baseColorTexture' not in pbr:
            check('baseColorFactor' in pbr,
                  '%s material %r has no baseColorFactor' % (label, material.get('name')))
        for key in ('metallicRoughnessTexture',):
            check(key not in pbr, '%s material %r has a texture (%s)' % (label, material.get('name'), key))
        for key in ('normalTexture', 'occlusionTexture', 'emissiveTexture'):
            check(key not in material, '%s material %r has a texture (%s)' % (label, material.get('name'), key))
        if 'baseColorTexture' in pbr:
            textured += 1
            if not allow_texture:
                fail('%s material %r has a base-colour texture' % (label, material.get('name')))
                continue
            check(material.get('name', '').startswith('detail-'),
                  '%s material %r carries the person atlas but is not named detail-*'
                  % (label, material.get('name')))
            check(pbr['baseColorTexture'].get('texCoord', 0) == 0,
                  '%s material %r samples a missing UV set' % (label, material.get('name')))
    if allow_texture:
        check(textured >= 1, '%s has no base-colour texture' % label)


def check_texcoords(gltf, label):
    for mesh in gltf.get('meshes', []):
        for primitive in mesh.get('primitives', []):
            material = gltf['materials'][primitive.get('material', -1)]
            if 'baseColorTexture' in material.get('pbrMetallicRoughness', {}):
                check('TEXCOORD_0' in primitive.get('attributes', {}),
                      '%s mesh %r samples a texture without TEXCOORD_0'
                      % (label, mesh.get('name')))


def check_room():
    label = 'room.glb'
    if not check(os.path.isfile(ROOM), 'missing %s' % os.path.relpath(ROOM, ROOT)):
        return
    gltf, binary = read_glb(ROOM)
    found, totals = scene_stats(gltf)
    stats['room'] = totals[2]
    check_flat(gltf, label, binary)
    check(totals[2] < 40000, '%s has %d tris, over the 40k room budget' % (label, totals[2]))
    check(not any(name.startswith('person-') or name in ('torso', 'head', 'arm-l', 'arm-r')
                  for name in found), '%s contains people nodes' % label)
    for name in ROOM_NODES:
        if not check(name in found, '%s has no node %r' % (label, name)):
            continue
        index = found[name][0]
        check('mesh' in gltf['nodes'][index], '%s node %r has no mesh' % (label, name))
    # Name chips are DOM chips over the seated people now: no label geometry
    # and no label anchors stay in the room asset.
    for name in ROOM_GONE_NODES:
        check(name not in found, '%s still has the node %r' % (label, name))
    for name in GONE_NODES:
        check(name not in found, '%s still has the removed label node %r' % (label, name))
    check(not any(name.startswith('label-') for name in found),
          '%s still carries label-* nodes' % label)
    lo, hi, tris = totals
    width, height = hi[0] - lo[0], hi[1] - lo[1]
    print('%-10s %6d tris  bbox x %.3f..%.3f  y %.3f..%.3f  z %.3f..%.3f' %
          (label, tris, lo[0], hi[0], lo[1], hi[1], lo[2], hi[2]))
    check(-0.001 <= lo[0] <= 0.011, 'room x min %.4f not at the west origin' % lo[0])
    check(hi[0] <= 6.05, 'room x max %.4f outside 6.05' % hi[0])
    check(hi[0] >= 5.99, 'room x max %.4f does not reach the east wall' % hi[0])
    check(-0.001 <= lo[2] <= 0.011, 'room z min %.4f not at the north origin' % lo[2])
    # The floor bump-out through the door is part of the mockup; the room box
    # itself stays 6.0 x 3.8 m and is checked on the floor and wall nodes below.
    check(hi[2] <= 4.70, 'room z max %.4f outside the 4.70 door recess' % hi[2])
    check(hi[2] >= 4.59, 'room z max %.4f does not reach the door recess end' % hi[2])
    check(abs(width - 6.0) < 0.06, 'room width %.3f, expected 6.0' % width)
    check(2.88 <= hi[1] <= 2.96, 'room top %.3f, expected the real 2.9 m walls plus cap' % hi[1])
    check(-0.15 <= lo[1] < 0.02, 'room floor is not at y = 0 (y min %.3f)' % lo[1])
    # main floor still the contract's 6.0 x 3.8 room box
    index, matrix = found['floor']
    flo, fhi = mesh_bbox(gltf, gltf['nodes'][index]['mesh'], matrix)
    check(abs((fhi[0] - flo[0]) - 6.0) < 0.06,
          'floor width %.3f, expected 6.0' % (fhi[0] - flo[0]))
    check(abs((fhi[2] - flo[2]) - 3.8) < 0.06,
          'floor depth %.3f, expected 3.8' % (fhi[2] - flo[2]))
    check(3.79 <= fhi[2] <= 3.85, 'floor z max %.3f does not reach the door wall' % fhi[2])
    # spot check the origin walls
    for name, axis, edge, value in (('wall-w', 0, 'min', 0.0), ('wall-n', 2, 'min', 0.0),
                                    ('wall-e', 0, 'max', 6.0), ('wall-s', 2, 'max', 3.8)):
        index, matrix = found[name]
        wlo, whi = mesh_bbox(gltf, gltf['nodes'][index]['mesh'], matrix)
        got = wlo[axis] if edge == 'min' else whi[axis]
        check(abs(got - value) < 0.011, '%s %s %.3f, expected %.2f' % (name, edge, got, value))
    # the door bump-out must sit inside the door opening and frame the floor
    index, matrix = found['floor-recess']
    rlo, rhi = mesh_bbox(gltf, gltf['nodes'][index]['mesh'], matrix)
    check(2.34 <= rlo[0] <= 2.36, 'floor-recess starts at x %.3f, expected the door curb' % rlo[0])
    check(3.65 <= rhi[0] <= 3.67, 'floor-recess ends at x %.3f, expected the door curb' % rhi[0])
    check(4.67 <= rhi[2] <= 4.70, 'floor-recess depth ends at z %.3f, expected 4.69' % rhi[2])
    check(0.13 <= rhi[1] <= 0.15, 'floor-recess curb cap top y %.3f, expected 0.144 m' % rhi[1])
    return found


def check_person(key):
    label = '%s.glb' % key
    path = os.path.join(PEOPLE, key + '.glb')
    if not check(os.path.isfile(path), 'missing %s' % os.path.relpath(path, ROOT)):
        return None
    gltf, binary = read_glb(path)
    check_flat(gltf, label, binary, allow_texture=True)
    material_names = [material.get('name', '') for material in gltf.get('materials', [])]
    check(any(name.startswith('hair-') for name in material_names),
          '%s has no hair-* material for the pixel-pass strand pattern' % label)
    check(not any(name.startswith('habbo-h-') for name in material_names),
          '%s still uses an unmarked habbo-h-* hair material' % label)
    found, totals = scene_stats(gltf)
    stats[key] = totals[2]
    root_name = 'person-' + key
    if not check(root_name in found, '%s has no root node %r' % (label, root_name)):
        return None
    root_index, root_matrix = found[root_name]
    root = gltf['nodes'][root_index]
    children = [gltf['nodes'][i].get('name') for i in root.get('children', [])]
    for child in PEOPLE_CHILDREN:
        check(child in children, '%s root has no child %r (has %r)' % (label, child, children))
        if child in found:
            index = found[child][0]
            check('mesh' in gltf['nodes'][index], '%s child %r has no mesh' % (label, child))
    if 'head' in found:
        index, matrix = found['head']
        head_node = gltf['nodes'][index]
        head_t = head_node.get('translation', [0, 0, 0])
        check(0.25 <= head_t[1] <= 0.50,
              '%s head pivot y %.3f is not at the neck (0.25..0.50)' % (label, head_t[1]))
        if 'mesh' in head_node:
            hlo, hhi = mesh_bbox(gltf, gltf['nodes'][index]['mesh'], matrix)
            top = hhi[1]
            print('%-10s %6d tris  head top %.3f m  bbox height %.3f m' %
                  (label, totals[2], top, totals[1][1] - totals[0][1]))
            check(0.55 <= top <= 1.0, '%s head top %.3f m outside 0.55..1.0' % (label, top))
        else:
            fail('%s head has no mesh' % label)
    for arm in ('arm-l', 'arm-r'):
        if arm in found:
            node = gltf['nodes'][found[arm][0]]
            t = node.get('translation', [0, 0, 0])
            check(abs(t[0]) >= 0.10, '%s %s pivot x %.3f is not at a shoulder' % (label, arm, t[0]))
            check(0.25 <= t[1] <= 0.50, '%s %s pivot y %.3f is not at the shoulder (0.25..0.50)'
                  % (label, arm, t[1]))
    lo, hi, tris = totals
    check(min(lo) > -3.0 and max(hi) < 3.0, '%s bbox is not metres around the origin: %r..%r'
          % (label, lo, hi))
    check(tris > 100, '%s has only %d triangles' % (label, tris))
    check(tris < 3000, '%s has %d tris, over the 3k person budget' % (label, tris))
    check(abs(root_matrix[0][3]) < 1e-4 and abs(root_matrix[1][3]) < 1e-4 and
          abs(root_matrix[2][3]) < 1e-4,
          '%s root is not at the origin' % label)
    return totals[2]


def check_standing(stem, key):
    """A standing pose: feet at the root origin, same rig nodes as seated."""
    label = '%s.glb' % stem
    path = os.path.join(STANDING, stem + '.glb')
    if not check(os.path.isfile(path), 'missing %s' % os.path.relpath(path, ROOT)):
        return None
    gltf, binary = read_glb(path)
    check_flat(gltf, label, binary, allow_texture=True)
    check_texcoords(gltf, label)
    material_names = [material.get('name', '') for material in gltf.get('materials', [])]
    check(any(name.startswith('hair-') for name in material_names),
          '%s has no hair-* material for the pixel-pass strand pattern' % label)
    found, totals = scene_stats(gltf)
    stats['standing:' + stem] = totals[2]
    root_name = 'person-' + key
    if not check(root_name in found, '%s has no root node %r' % (label, root_name)):
        return None
    root_index, root_matrix = found[root_name]
    root = gltf['nodes'][root_index]
    children = [gltf['nodes'][i].get('name') for i in root.get('children', [])]
    for child in PEOPLE_CHILDREN:
        check(child in children, '%s root has no child %r (has %r)' % (label, child, children))
        if child in found:
            index = found[child][0]
            check('mesh' in gltf['nodes'][index], '%s child %r has no mesh' % (label, child))
    if 'head' in found:
        index, matrix = found['head']
        head_node = gltf['nodes'][index]
        head_t = head_node.get('translation', [0, 0, 0])
        check(0.50 <= head_t[1] <= 1.05,
              '%s head pivot y %.3f is not at the neck (0.50..1.05)' % (label, head_t[1]))
        if 'mesh' in head_node:
            hlo, hhi = mesh_bbox(gltf, gltf['nodes'][index]['mesh'], matrix)
            top = hhi[1]
            print('%-14s %6d tris  head top %.3f m  bbox height %.3f m' %
                  (label, totals[2], top, totals[1][1] - totals[0][1]))
            check(1.05 <= top <= 1.55, '%s head top %.3f m outside 1.05..1.55' % (label, top))
        else:
            fail('%s head has no mesh' % label)
    for arm in ('arm-l', 'arm-r'):
        if arm in found:
            node = gltf['nodes'][found[arm][0]]
            t = node.get('translation', [0, 0, 0])
            check(abs(t[0]) >= 0.10, '%s %s pivot x %.3f is not at a shoulder' % (label, arm, t[0]))
            check(0.50 <= t[1] <= 1.05, '%s %s pivot y %.3f is not at the shoulder (0.50..1.05)'
                  % (label, arm, t[1]))
    lo, hi, tris = totals
    check(min(lo) > -3.0 and max(hi) < 3.0, '%s bbox is not metres around the origin: %r..%r'
          % (label, lo, hi))
    check(-0.002 <= lo[1] <= 0.02, '%s feet are not on the root origin (y min %.3f)' % (label, lo[1]))
    check(tris > 100, '%s has only %d triangles' % (label, tris))
    check(tris < 3000, '%s has %d tris, over the 3k person budget' % (label, tris))
    check(abs(root_matrix[0][3]) < 1e-4 and abs(root_matrix[1][3]) < 1e-4 and
          abs(root_matrix[2][3]) < 1e-4,
          '%s root is not at the origin' % label)
    return totals[2]


def check_props():
    """Person props: the manifest lists every file, each parses, stays flat
    (Matteo's laptop: exactly the koi sheet), small, and has one prop-* root."""
    label = 'props/manifest.json'
    if not check(os.path.isfile(PROPS_MANIFEST), 'missing %s' % os.path.relpath(PROPS_MANIFEST, ROOT)):
        return 0
    with open(PROPS_MANIFEST, encoding='utf-8') as handle:
        manifest = json.load(handle)
    people = manifest.get('people', {})
    total = 0
    for person, files in PROP_FILES.items():
        listed = [entry.get('file') for entry in people.get(person, [])]
        check(sorted(listed) == sorted(files), '%s lists %r for %s, expected %r'
              % (label, listed, person, files))
    for person, entries in people.items():
        for entry in entries:
            rel = entry.get('file', '')
            path = os.path.join(PROPS_DIR, rel)
            check(entry.get('frame') in ('seat', 'room'), '%s %s has frame %r'
                  % (label, rel, entry.get('frame')))
            if entry.get('frame') == 'room':
                check(isinstance(entry.get('seats'), list) and entry['seats'],
                      '%s %s is room-framed but lists no seats' % (label, rel))
            if not check(os.path.isfile(path), 'missing prop %s' % rel):
                continue
            gltf, binary = read_glb(path)
            found, totals = scene_stats(gltf)
            textured = rel in PROP_TEXTURED
            check_flat(gltf, rel, binary, allow_texture=textured)
            if textured:
                check_texcoords(gltf, rel)
            stem = os.path.splitext(os.path.basename(rel))[0]
            check('prop-%s-%s' % (person, stem) in found, '%s has no prop-%s-%s node'
                  % (rel, person, stem))
            check(0 < totals[2] < 1500, '%s has %d tris, budget 1500' % (rel, totals[2]))
            check(manifest.get('tris', {}).get(rel) == totals[2],
                  '%s tris %r != parsed %d' % (label, manifest.get('tris', {}).get(rel), totals[2]))
            lo, hi = totals[0], totals[1]
            if entry.get('frame') == 'seat':
                # seat frame: on the desk top, within about a desk's reach
                check(-0.01 <= lo[1] and hi[1] < 0.5, '%s height %.3f..%.3f off the desk top'
                      % (rel, lo[1], hi[1]))
                check(max(abs(lo[0]), abs(hi[0])) < 0.7 and -0.1 < hi[2] and lo[2] > -0.8,
                      '%s reaches outside the seat anchor box' % rel)
            print('%-22s %5d tris' % (rel, totals[2]))
            total += totals[2]
    stats['props'] = total
    return total


def load_json(path, label):
    if not check(os.path.isfile(path), 'missing %s' % os.path.relpath(path, ROOT)):
        return None
    with open(path, 'r', encoding='utf-8') as handle:
        try:
            return json.load(handle)
        except ValueError as error:
            fail('%s is not JSON: %s' % (label, error))
            return None


def roster_looks():
    """The looks of the active set (characters/active-set.json, default room310), by slug."""
    set_file = os.path.join(CHARACTERS_DIR, 'active-set.json')
    name = 'room310'
    if os.path.isfile(set_file):
        name = load_json(set_file, 'active-set.json').get('set', name)
    folder = os.path.join(CHARACTERS_DIR, name)
    looks = {}
    if not check(os.path.isdir(folder), 'missing %s' % os.path.relpath(folder, ROOT)):
        return looks
    for entry in sorted(os.listdir(folder)):
        if entry.endswith('.json'):
            look = load_json(os.path.join(folder, entry), entry)
            if look is not None:
                looks[entry[:-5]] = look
    return looks


def worn_ids(look):
    ids = [look['body']['head']] if isinstance(look.get('body', {}).get('head'), str) else []
    for item in (look.get('wear') or {}).values():
        if isinstance(item, dict) and isinstance(item.get('id'), str):
            ids.append(item['id'])
    return ids


def check_roster(looks):
    """The roster is the 13 people; their heights are the manifest's; characters.json carries them."""
    check(sorted(looks) == sorted(KEYS), 'roster files are %r, expected %r' % (sorted(looks), sorted(KEYS)))
    for key, look in looks.items():
        check(look.get('id') == key, 'characters/%s.json has id %r' % (key, look.get('id')))
        height = look.get('body', {}).get('height')
        if key in HEIGHTS:
            check(isinstance(height, (int, float)) and abs(height - HEIGHTS[key]) < 1e-9,
                  '%s.json body.height %r, expected %.2f' % (key, height, HEIGHTS[key]))
    library = load_json(CHARACTERS_JSON, 'characters.json')
    if library is not None:
        carried = library.get('characters', {})
        extra = sorted(set(carried) - set(looks) - {NEW_CHARACTER_SLUG})
        missing = sorted(set(looks) - set(carried))
        check(not extra and not missing, 'characters.json differs from the roster files (extra %r, missing %r)'
              % (extra, missing))
        for key, look in looks.items():
            if key in carried:
                # `consent` is a repo-file field that pack.mjs leaves out of characters.json
                stripped = {k: v for k, v in look.items() if k not in ('$schema', 'consent')}
                check(carried[key] == stripped, 'characters.json entry %s is out of date (run pack.mjs)' % key)
    stats['roster'] = len(looks)


def check_parts(looks):
    """Every part a roster look (or the new-character look) wears is in the slim index with its glb on disk."""
    index = load_json(os.path.join(PARTS, 'index.slim.json'), 'parts/index.slim.json')
    if index is None:
        return
    parts = index.get('parts', {})
    wanted = {}
    new_look = os.path.join(CHARACTERS_DIR, NEW_CHARACTER_SLUG + '.json')
    sources = dict(looks)
    if os.path.isfile(new_look):
        sources[NEW_CHARACTER_SLUG] = load_json(new_look, 'default-new.json') or {}
    for slug, look in sources.items():
        for pid in worn_ids(look):
            wanted.setdefault(pid, slug)
    for pid, slug in sorted(wanted.items()):
        entry = parts.get(pid)
        if not check(entry is not None, 'part %r worn by %s is not in parts/index.slim.json' % (pid, slug)):
            continue
        rel = (entry.get('files') or {}).get('seated') if isinstance(entry.get('files'), dict) else None
        if rel is None:
            rel = entry.get('file')
        if rel is None:
            # the slim index keeps only ids; the glb path is the library layout parts/<category>/<id>.glb
            rel = '%s/%s.glb' % (entry.get('category'), pid)
        path = os.path.join(PARTS, rel)
        if check(os.path.isfile(path), 'part %r: missing %s' % (pid, os.path.relpath(path, ROOT))):
            with open(path, 'rb') as handle:
                check(handle.read(4) == b'glTF', 'part %r: %s is not a glb' % (pid, rel))
    stats['parts'] = len(wanted)


def check_pack():
    """pack.json describes pack.seated.bin / pack.stand.bin: sizes, slices, budget."""
    manifest = load_json(os.path.join(PARTS, 'pack.json'), 'parts/pack.json')
    if manifest is None:
        return
    for kind in ('seated', 'stand'):
        info = manifest.get(kind) or {}
        path = os.path.join(PARTS, info.get('file', 'pack.%s.bin' % kind))
        if not check(os.path.isfile(path), 'missing %s' % os.path.relpath(path, ROOT)):
            continue
        with open(path, 'rb') as handle:
            data = handle.read()
        if info.get('encoding') == 'gzip':
            # the pack file is one gzip stream (Cloudflare does not compress an octet-stream); offsets are of the unpacked data
            check(len(data) == info.get('gzip'), 'pack.%s.bin is %d bytes, pack.json says gzip %r' % (kind, len(data), info.get('gzip')))
            try:
                data = zlib.decompress(data, 16 + zlib.MAX_WBITS)
            except zlib.error as error:
                check(False, 'pack.%s.bin is not a gzip stream: %s' % (kind, error))
                continue
        check(len(data) == info.get('bytes'), 'pack.%s.bin holds %d bytes, pack.json says %r' % (kind, len(data), info.get('bytes')))
        for pid, record in (manifest.get('parts') or {}).items():
            file = (record.get('files') or {}).get(kind)
            if not file:
                continue
            offset, size = file['offset'], file['bytes']
            if not check(offset + size <= len(data), 'pack.%s.bin: slice of %s is outside the file' % (kind, pid)):
                continue
            chunk = data[offset:offset + size]
            magic, version, length = struct.unpack_from('<III', chunk, 0)
            check(magic == 0x46546C67 and version == 2 and length == size,
                  'pack.%s.bin: slice of %s is not a glb of %d bytes' % (kind, pid, size))
    gzip_bytes = (manifest.get('seated') or {}).get('gzip', 0)
    check(0 < gzip_bytes <= PACK_GZIP_LIMIT, 'roster pack is %r bytes gzipped, limit %d' % (gzip_bytes, PACK_GZIP_LIMIT))
    stats['pack gzip'] = gzip_bytes


def check_manifest(room_tris):
    label = 'manifest.json'
    manifest = load_json(MANIFEST, label)
    if manifest is None:
        return
    check(manifest.get('theme') == 'habbo', 'manifest theme is not habbo')
    people = manifest.get('people', {})
    check(sorted(people) == sorted(KEYS), 'manifest people keys are %r' % sorted(people))
    for key in KEYS:
        entry = people.get(key, {})
        check(abs(entry.get('heightM', -1) - HEIGHTS[key]) < 1e-9,
              'manifest height for %s is %r, expected %.2f' % (key, entry.get('heightM'), HEIGHTS[key]))
    tris = manifest.get('tris', {})
    check(tris.get('room') == room_tris, 'manifest room tris %r != parsed %d' % (tris.get('room'), room_tris))
    check(tris.get('props') == stats.get('props'),
          'manifest props tris %r != parsed %r' % (tris.get('props'), stats.get('props')))
    check('standing' not in manifest, 'manifest still lists the archived standing glbs (they are in %s)'
          % os.path.relpath(LEGACY_MANIFEST, ROOT))


def check_legacy_manifest(people_tris, standing_tris, standing):
    """archive/legacy-people/manifest.json: heights and triangle counts of the baked glbs."""
    manifest = load_json(LEGACY_MANIFEST, 'legacy manifest.json')
    if manifest is None:
        return
    people = manifest.get('people', {})
    check(sorted(people) == sorted(KEYS), 'legacy manifest people keys are %r' % sorted(people))
    for key in KEYS:
        entry = people.get(key, {})
        check(abs(entry.get('heightM', -1) - HEIGHTS[key]) < 1e-9,
              'legacy manifest height for %s is %r, expected %.2f' % (key, entry.get('heightM'), HEIGHTS[key]))
    standing_files = manifest.get('standing', {})
    check(sorted(standing_files) == sorted(STANDING_FILES),
          'legacy manifest standing keys are %r' % sorted(standing_files))
    for stem, key in STANDING_FILES.items():
        entry = standing_files.get(stem, {})
        check(abs(entry.get('heightM', -1) - HEIGHTS[key]) < 1e-9,
              'legacy manifest height for standing %s is %r, expected %.2f'
              % (stem, entry.get('heightM'), HEIGHTS[key]))
        check(entry.get('tris') == standing.get(stem),
              'legacy manifest tris for standing %s is %r, parsed %r'
              % (stem, entry.get('tris'), standing.get(stem)))
    tris = manifest.get('tris', {})
    check(tris.get('people') == people_tris,
          'legacy manifest people tris %r != parsed %d' % (tris.get('people'), people_tris))
    check(tris.get('standing') == standing_tris,
          'legacy manifest standing tris %r != parsed %d' % (tris.get('standing'), standing_tris))


def check_legacy():
    """The archived baked people: same checks as before T20, against archive/legacy-people."""
    if not check(os.path.isdir(PEOPLE), 'missing %s' % os.path.relpath(PEOPLE, ROOT)):
        return
    people_tris = 0
    for key in KEYS:
        tris = check_person(key)
        if tris:
            people_tris += tris
    if check(os.path.isdir(STANDING), 'missing %s' % os.path.relpath(STANDING, ROOT)):
        standing = {}
        standing_tris = 0
        for stem, key in STANDING_FILES.items():
            tris = check_standing(stem, key)
            if tris:
                standing[stem] = tris
                standing_tris += tris
        check_legacy_manifest(people_tris, standing_tris, standing)
        print('legacy: people %d tris + standing %d tris' % (people_tris, standing_tris))


def main():
    legacy = '--legacy' in sys.argv[1:]
    print('habbo check: %s%s' % (os.path.relpath(OUT, ROOT), ' (+ archived people)' if legacy else ''))
    check_room()
    check_props()
    looks = roster_looks()
    check_roster(looks)
    check_parts(looks)
    check_pack()
    check_manifest(stats.get('room', 0))
    print('room %d tris, props %d tris, roster %d looks, %d worn parts, roster pack %d bytes gzipped' %
          (stats.get('room', 0), stats.get('props', 0), stats.get('roster', 0), stats.get('parts', 0),
           stats.get('pack gzip', 0)))
    if legacy:
        check_legacy()
    return report()


def report():
    if problems:
        print('\nFAIL (%d)' % len(problems))
        for problem in problems:
            print('  - ' + problem)
        return 1
    print('\nOK: habbo assets pass every check')
    return 0


if __name__ == '__main__':
    sys.exit(main())
