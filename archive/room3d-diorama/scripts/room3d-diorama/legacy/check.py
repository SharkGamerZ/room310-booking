#!/usr/bin/env python3
"""Check the diorama room and people glbs against the 2026-12-07 contract.

Plain python3, standard library only.  Run from the repo root:

  python3 scripts/room3d/diorama/check.py [public/room3d/diorama]

Asserts: every file exists, the required room/people node names are present,
seated head tops sit between 0.55 and 1.0 m above the seat origin, the tri
budgets (room < 30000, each person < 3000), the room bbox in glTF Y-up, and
that every primitive carries COLOR_0 or a base-colour texture.

The only box exception is the `door-recess` node (a child of wall-s): it may
project 0.80 m past the south wall, so its glTF z may reach 4.65.  Every other
node keeps the 6.0 x 3.8 m bound.
"""
import json
import math
import os
import struct
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
DEFAULT_DIR = os.path.join(ROOT, "public", "room3d", "diorama")
DIR = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_DIR

PEOPLE = ["lorenzo", "matteo", "chiara", "francesco", "vladimiro", "elia",
          "marco", "andrea", "taha", "desensi", "saverio", "guest"]
ROOM_NODES = (["wall-n", "wall-e", "wall-s", "wall-w", "floor"] +
              ["desk-" + c for c in "ABCDE"] +
              ["chair-%d" % i for i in range(1, 11)] +
              ["monitor-%d" % i for i in (1, 2, 3, 4, 5, 6, 8, 9, 10)] +
              ["laptop-7"])
PERSON_NODES = ["torso", "head", "arm-l", "arm-r"]

COMP = {5120: ("b", 1), 5121: ("B", 1), 5122: ("h", 2), 5123: ("H", 2),
        5125: ("I", 4), 5126: ("f", 4)}
NCOMP = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT2": 4,
         "MAT3": 9, "MAT4": 16}

errors = []


def fail(msg):
    errors.append(msg)
    print("FAIL " + msg)


def read_glb(path):
    with open(path, "rb") as fh:
        data = fh.read()
    if len(data) < 20:
        raise ValueError("file too short")
    magic, version, length = struct.unpack_from("<4sII", data, 0)
    if magic != b"glTF" or version != 2:
        raise ValueError("not a glTF 2 binary")
    if length != len(data):
        raise ValueError("header length %d != file size %d" % (length, len(data)))
    off = 12
    js = None
    binary = b""
    while off + 8 <= len(data):
        clen, ctype = struct.unpack_from("<I4s", data, off)
        off += 8
        chunk = data[off:off + clen]
        off += clen
        if ctype == b"JSON":
            js = json.loads(chunk.decode("utf-8"))
        elif ctype == b"BIN\x00":
            binary = chunk
    if js is None:
        raise ValueError("no JSON chunk")
    return js, binary


def accessor(doc, binary, index):
    acc = doc["accessors"][index]
    bv = doc["bufferViews"][acc["bufferView"]]
    comp, size = COMP[acc["componentType"]]
    n = NCOMP[acc["type"]]
    count = acc["count"]
    start = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
    stride = bv.get("byteStride", size * n)
    out = []
    for i in range(count):
        vals = struct.unpack_from("<" + comp * n, binary, start + i * stride)
        if acc.get("normalized"):
            denom = 255.0 if acc["componentType"] == 5121 else 65535.0
            vals = tuple(v / denom for v in vals)
        out.append(vals[0] if n == 1 else vals)
    return out


def mat_identity():
    return [[1.0, 0.0, 0.0, 0.0], [0.0, 1.0, 0.0, 0.0],
            [0.0, 0.0, 1.0, 0.0], [0.0, 0.0, 0.0, 1.0]]


def mat_mul(a, b):
    return [[sum(a[i][k] * b[k][j] for k in range(4)) for j in range(4)]
            for i in range(4)]


def mat_vec(m, v):
    return (m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2] + m[0][3],
            m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2] + m[1][3],
            m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2] + m[2][3])


def node_matrix(node):
    if "matrix" in node:
        m = node["matrix"]
        return [[m[c * 4 + r] for c in range(4)] for r in range(4)]
    t = node.get("translation", [0.0, 0.0, 0.0])
    q = node.get("rotation", [0.0, 0.0, 0.0, 1.0])
    s = node.get("scale", [1.0, 1.0, 1.0])
    x, y, z, w = q
    r = [[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
         [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
         [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]]
    m = mat_identity()
    for i in range(3):
        for j in range(3):
            m[i][j] = r[i][j] * s[j]
        m[i][3] = t[i]
    return m


def walk(doc, fn):
    nodes = doc.get("nodes", [])
    seen = set()

    def rec(index, parent):
        if index in seen:
            return
        seen.add(index)
        node = nodes[index]
        world = mat_mul(parent, node_matrix(node))
        fn(node, world)
        for child in node.get("children", []):
            rec(child, world)

    scene = doc.get("scenes", [{}])[doc.get("scene", 0)]
    for index in scene.get("nodes", []):
        rec(index, mat_identity())


def triangles(doc, binary):
    total = 0
    mesh_tris = []
    for mesh in doc.get("meshes", []):
        mt = 0
        for prim in mesh.get("primitives", []):
            mode = prim.get("mode", 4)
            if mode != 4:
                fail("primitive mode %d in mesh %s (expected triangles)" % (mode, mesh.get("name")))
                continue
            if "indices" in prim:
                n = doc["accessors"][prim["indices"]]["count"]
            else:
                n = doc["accessors"][prim["attributes"]["POSITION"]]["count"]
            mt += n // 3
        mesh_tris.append(mt)
        total += mt
    return total, mesh_tris


def check_material_colors(doc):
    for mi, mesh in enumerate(doc.get("meshes", [])):
        for prim in mesh.get("primitives", []):
            attrs = prim.get("attributes", {})
            tex = False
            if "material" in prim:
                mat = doc.get("materials", [])[prim["material"]]
                pbr = mat.get("pbrMetallicRoughness", {})
                tex = "baseColorTexture" in pbr
            if "COLOR_0" not in attrs and not tex:
                fail("mesh %s primitive has neither COLOR_0 nor baseColorTexture"
                     % mesh.get("name"))


def bbox(doc, binary, include=None, exclude=()):
    lo = [float("inf")] * 3
    hi = [-float("inf")] * 3
    def visit(node, world):
        name = node.get("name", "")
        if include is not None and name not in include:
            return
        if name in exclude:
            return
        if "mesh" not in node:
            return
        for prim in doc["meshes"][node["mesh"]].get("primitives", []):
            for p in accessor(doc, binary, prim["attributes"]["POSITION"]):
                v = mat_vec(world, p)
                for i in range(3):
                    lo[i] = min(lo[i], v[i])
                    hi[i] = max(hi[i], v[i])
    walk(doc, visit)
    return lo, hi


def node_names(doc):
    return [n.get("name", "") for n in doc.get("nodes", [])]


def node_children(doc, name):
    nodes = doc.get("nodes", [])
    index = None
    for i, n in enumerate(nodes):
        if n.get("name") == name:
            index = i
            break
    if index is None:
        return []
    out = []
    stack = list(nodes[index].get("children", []))
    while stack:
        i = stack.pop()
        out.append(nodes[i].get("name", ""))
        stack.extend(nodes[i].get("children", []))
    return out


def check_unique_names(doc, label):
    names = [n for n in node_names(doc) if n]
    dupes = sorted({n for n in names if names.count(n) > 1})
    if dupes:
        fail("%s has duplicate node names: %s" % (label, ", ".join(dupes)))


def check_room():
    path = os.path.join(DIR, "room.glb")
    if not os.path.isfile(path):
        fail("missing room.glb")
        return None
    doc, binary = read_glb(path)
    check_unique_names(doc, "room.glb")
    names = node_names(doc)
    for req in ROOM_NODES:
        if req not in names:
            fail("room.glb missing node %s" % req)
    tri, per_mesh = triangles(doc, binary)
    if tri >= 30000:
        fail("room has %d triangles (budget < 30000)" % tri)
    lo, hi = bbox(doc, binary)
    # The door recess is the one allowed exception: it projects 0.80 m past
    # the south wall (glTF z up to 4.65) as in the approved mockup.  Everything
    # else must stay inside the 6.0 x 3.8 m box.
    lo_main, hi_main = bbox(doc, binary, exclude=("door-recess",))
    if not (0.0 <= lo_main[0] and hi_main[0] <= 6.05):
        fail("room bbox x [%.3f, %.3f] outside [0, 6.05]" % (lo_main[0], hi_main[0]))
    if not (0.0 <= lo_main[2] and hi_main[2] <= 3.85):
        fail("room bbox z [%.3f, %.3f] outside [0, 3.85] (excluding door-recess)"
             % (lo_main[2], hi_main[2]))
    recess = "door-recess" in node_names(doc)
    if recess:
        lo_r, hi_r = bbox(doc, binary, include=("door-recess",))
        if not (0.0 <= lo_r[0] and hi_r[0] <= 6.05 and lo_r[2] >= 3.70 and hi_r[2] <= 4.65):
            fail("door-recess bbox x [%.3f, %.3f] z [%.3f, %.3f] outside "
                 "x [0, 6.05] z [3.70, 4.65]" % (lo_r[0], hi_r[0], lo_r[2], hi_r[2]))
        print("recess                 z [%.2f, %.2f]  (allowed <= 4.65)"
              % (lo_r[2], hi_r[2]))
    check_material_colors(doc)
    print("room       %6d tris   x [%.2f, %.2f]  y [%.2f, %.2f]  z [%.2f, %.2f]"
          % (tri, lo[0], hi[0], lo[1], hi[1], lo[2], hi[2]))
    return tri


def check_person(key):
    path = os.path.join(DIR, "people", key + ".glb")
    if not os.path.isfile(path):
        fail("missing people/%s.glb" % key)
        return 0
    doc, binary = read_glb(path)
    check_unique_names(doc, key + ".glb")
    names = node_names(doc)
    root_name = "person-" + key
    if root_name not in names:
        fail("%s.glb missing root node %s" % (key, root_name))
    for req in PERSON_NODES:
        if req not in names:
            fail("%s.glb missing child node %s" % (key, req))
    children = node_children(doc, root_name)
    if "torso" not in children:
        fail("%s.glb torso is not a child of the person root" % key)
    for req in PERSON_NODES:
        if req not in children and req in names:
            fail("%s.glb %s is not below the person root" % (key, req))
    if "head" in children:
        pass
    root = next((n for n in doc.get("nodes", []) if n.get("name") == root_name), {})
    if any(abs(v) > 1e-6 for v in root.get("translation", [0.0, 0.0, 0.0])):
        fail("%s.glb person root has a non-zero translation" % key)
    tri, per_mesh = triangles(doc, binary)
    if tri >= 3000:
        fail("%s has %d triangles (budget < 3000)" % (key, tri))
    lo, hi = bbox(doc, binary)
    head_top = hi[1]
    if not (0.55 <= head_top <= 1.00):
        fail("%s seated head top %.3f m above origin (want 0.55..1.0)"
             % (key, head_top))
    check_material_colors(doc)
    print("%-10s %6d tris   head top %.3f m   width %.2f m"
          % (key, tri, head_top, hi[0] - lo[0]))
    return tri


def check_manifest(room_tris, people_tris):
    path = os.path.join(DIR, "manifest.json")
    if not os.path.isfile(path):
        fail("missing manifest.json")
        return
    with open(path, "r", encoding="utf-8") as fh:
        data = json.load(fh)
    if data.get("theme") != "diorama":
        fail("manifest theme is %r, expected diorama" % data.get("theme"))
    people = data.get("people", {})
    for key in PEOPLE:
        if key not in people:
            fail("manifest missing person %s" % key)
        elif not isinstance(people[key].get("heightM"), (int, float)):
            fail("manifest heightM for %s is not a number" % key)
    extra = set(people) - set(PEOPLE)
    if extra:
        fail("manifest has unexpected people: %s" % sorted(extra))
    tris = data.get("tris", {})
    if room_tris is not None and tris.get("room") != room_tris:
        fail("manifest room tris %r != measured %d" % (tris.get("room"), room_tris))
    if people_tris is not None and tris.get("people") != people_tris:
        fail("manifest people tris %r != measured %d"
             % (tris.get("people"), people_tris))
    print("manifest   room %r people %r  (%d people)"
          % (tris.get("room"), tris.get("people"), len(people)))


def main():
    print("checking", os.path.relpath(DIR, ROOT))
    room_tris = check_room()
    people_tris = 0
    for key in PEOPLE:
        people_tris += check_person(key)
    check_manifest(room_tris, people_tris)
    if errors:
        print("\n%d FAILURE(S)" % len(errors))
        return 1
    print("\nOK: 12 people + room within the contract")
    return 0


if __name__ == "__main__":
    sys.exit(main())
